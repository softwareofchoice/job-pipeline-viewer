# The viewer's own IAM user (ADR-004, ADR-006): it may run read-only Athena
# queries over the pipeline's curated tables and nothing else.
#
# The bucket, Glue database and Athena workgroup belong to the
# job-listing-pipeline repo's Terraform. This stack only LOOKS THEM UP by name
# and never changes them. The data sources fail at plan time if they don't
# exist, so apply the pipeline's stack first.
#
# The access key is created by hand with the AWS CLI, NOT here, so the secret
# never lands in the Terraform state.

variable "region" {
  description = "AWS region of the pipeline's data bucket and Athena workgroup"
  type        = string
  default     = "us-east-2"
}

variable "data_bucket" {
  description = "The pipeline's data bucket; default follows its naming: jobpipe-data-<account>-<region>"
  type        = string
  default     = null
}

variable "athena_workgroup" {
  description = "The pipeline's Athena workgroup (it enforces the 1 GB scan cap and result location)"
  type        = string
  default     = "jobpipe"
}

variable "glue_database" {
  description = "The pipeline's Glue database with the curated tables"
  type        = string
  default     = "jobpipe"
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      project    = "jobpipe"
      managed_by = "terraform"
      stack      = "viewer"
    }
  }
}

data "aws_caller_identity" "current" {}

locals {
  account               = data.aws_caller_identity.current.account_id
  bucket_name           = coalesce(var.data_bucket, "jobpipe-data-${local.account}-${var.region}")
  curated_prefix        = "curated"
  athena_results_prefix = "athena-results"
  glue_arn_prefix       = "arn:aws:glue:${var.region}:${local.account}"
  # The AWS provider has no data source for Athena workgroups; the ARN is
  # predictable. A wrong name just means queries are denied.
  workgroup_arn = "arn:aws:athena:${var.region}:${local.account}:workgroup/${var.athena_workgroup}"
}

# Lookups: fail early if the pipeline's resources aren't there.
data "aws_s3_bucket" "data" {
  bucket = local.bucket_name
}

data "aws_glue_catalog_table" "top_matches" {
  database_name = var.glue_database
  name          = "top_matches"
}

resource "aws_iam_user" "viewer" {
  name = "jobpipe-viewer"
  path = "/jobpipe/"
}

data "aws_iam_policy_document" "viewer" {
  # Queries may only run in the pipeline's workgroup, so its scan cap and
  # enforced result location always apply.
  statement {
    sid = "RunQueriesInJobpipeWorkgroup"
    actions = [
      "athena:StartQueryExecution",
      "athena:GetQueryExecution",
      "athena:GetQueryResults",
      "athena:StopQueryExecution",
      "athena:GetWorkGroup",
    ]
    resources = [local.workgroup_arn]
  }

  # Athena reads table definitions from Glue on the caller's behalf. Read
  # only: no CreateTable, UpdateTable, DeleteTable.
  statement {
    sid = "ReadCuratedCatalog"
    actions = [
      "glue:GetDatabase",
      "glue:GetTable",
      "glue:GetTables",
      "glue:GetPartition",
      "glue:GetPartitions",
    ]
    resources = [
      "${local.glue_arn_prefix}:catalog",
      "${local.glue_arn_prefix}:database/${var.glue_database}",
      "${local.glue_arn_prefix}:table/${var.glue_database}/*",
    ]
  }

  # Athena also reads the Parquet files with the caller's permissions.
  statement {
    sid       = "ListCuratedAndResults"
    actions   = ["s3:ListBucket"]
    resources = [data.aws_s3_bucket.data.arn]
    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values = flatten([
        for p in [local.curated_prefix, local.athena_results_prefix] : ["${p}/", "${p}/*"]
      ])
    }
  }

  statement {
    sid       = "BucketLocation"
    actions   = ["s3:GetBucketLocation"]
    resources = [data.aws_s3_bucket.data.arn]
  }

  statement {
    sid       = "ReadCurated"
    actions   = ["s3:GetObject"]
    resources = ["${data.aws_s3_bucket.data.arn}/${local.curated_prefix}/*"]
  }

  # Athena writes each query's result CSV here as the caller, and
  # GetQueryResults reads it back. The pipeline's lifecycle rule expires them.
  statement {
    sid = "WriteQueryResults"
    actions = [
      "s3:GetObject",
      "s3:PutObject",
      "s3:AbortMultipartUpload",
      "s3:ListMultipartUploadParts",
    ]
    resources = ["${data.aws_s3_bucket.data.arn}/${local.athena_results_prefix}/*"]
  }
}

resource "aws_iam_policy" "viewer" {
  name        = "jobpipe-viewer-athena-ro"
  path        = "/jobpipe/"
  description = "jobpipe viewer: read-only Athena queries over the curated tables"
  policy      = data.aws_iam_policy_document.viewer.json
}

resource "aws_iam_user_policy_attachment" "viewer" {
  user       = aws_iam_user.viewer.name
  policy_arn = aws_iam_policy.viewer.arn
}

output "viewer_user" {
  description = "Create its access key with: aws iam create-access-key --user-name <this>"
  value       = aws_iam_user.viewer.name
}

output "curated_tables_found" {
  description = "Sanity check: the pipeline's Glue table this stack found"
  value       = "${var.glue_database}.${data.aws_glue_catalog_table.top_matches.name}"
}
