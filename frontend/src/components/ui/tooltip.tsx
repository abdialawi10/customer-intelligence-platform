import * as React from 'react'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import { Info } from 'lucide-react'
import { cn } from '@/lib/utils'
import { GLOSSARY } from '@/lib/glossary'

export const TooltipProvider = TooltipPrimitive.Provider

export function Tooltip({ content, children, side = 'top' }: { content: React.ReactNode; children: React.ReactNode; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  return (
    <TooltipPrimitive.Root delayDuration={150}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          collisionPadding={12}
          className="z-50 max-w-xs rounded-md border bg-surface px-3 py-2 text-xs leading-5 text-foreground shadow-md"
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}

/** Small info icon that explains a metric: formula + plain-language meaning. */
export function InfoTip({ term, text, className }: { term?: string; text?: React.ReactNode; className?: string }) {
  const g = term ? GLOSSARY[term] : undefined
  const content = g ? (
    <div className="space-y-1">
      <div className="font-semibold">{g.label}</div>
      <div className="font-mono text-2xs text-muted-foreground">{g.formula}</div>
      <div>{g.plain}</div>
    </div>
  ) : (
    text
  )
  return (
    <Tooltip content={content}>
      <button
        type="button"
        aria-label={g ? `How ${g.label} is calculated` : 'More information'}
        className={cn('inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground hover:text-foreground', className)}
      >
        <Info className="h-3.5 w-3.5" />
      </button>
    </Tooltip>
  )
}
