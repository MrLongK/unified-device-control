import { Card, CardBody, CardDescription, CardHeader, CardTitle } from '../ui/card'
import { cn } from '../../lib/utils'

export function SectionCard({
  title,
  description,
  action,
  className,
  bodyClassName,
  children,
}: {
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
  bodyClassName?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Card className={className}>
      <CardHeader>
        <div>
          <CardTitle>{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {action}
      </CardHeader>
      <CardBody className={cn('pt-4', bodyClassName)}>{children}</CardBody>
    </Card>
  )
}
