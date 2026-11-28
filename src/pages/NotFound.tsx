import { Link } from 'react-router-dom'
import { SearchX } from 'lucide-react'
import { EmptyState } from '@/components/ui'

export default function NotFound() {
  return (
    <div className="mx-auto max-w-lg px-4 py-16">
      <EmptyState
        icon={<SearchX className="size-6" />}
        title="Page not found"
        body="This page does not exist. If you followed a payment link, ask the sender to share it again."
        action={<Link to="/" className="btn-primary">Back to home</Link>}
      />
    </div>
  )
}
