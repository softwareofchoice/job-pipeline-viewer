import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import App from './App'
import BoardsPage from './pages/Boards'
import MatchesPage from './pages/Matches'
import PostingPage from './pages/Posting'
import TrendsPage from './pages/Trends'
import './index.css'

const router = createBrowserRouter([
  {
    path: '/',
    element: <App />,
    children: [
      { index: true, element: <MatchesPage /> },
      { path: 'postings/:key', element: <PostingPage /> },
      { path: 'boards', element: <BoardsPage /> },
      { path: 'trends', element: <TrendsPage /> },
    ],
  },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
