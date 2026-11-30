terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }

  # State goes in the pipeline's existing Terraform state bucket, under its
  # own key, so this stack never touches the pipeline's state (ADR-006).
  # Bucket name and region come from backend.hcl (git-ignored; see
  # backend.hcl.example), because a backend block can't use variables:
  #   terraform init -backend-config=backend.hcl
  backend "s3" {
    key          = "jobpipe/viewer.tfstate"
    encrypt      = true
    use_lockfile = true
  }
}
