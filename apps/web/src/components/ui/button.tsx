import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';

import { ACTION_CLASS, ACTIVE_STATE_CLASS } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        // Owner request U1 (ADR-114): every action button is blue; the chosen one is white with a
        // blue border. Outline / secondary keep their names for callers but share the look.
        default: `${ACTION_CLASS} ${ACTIVE_STATE_CLASS}`,
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline: `${ACTION_CLASS} ${ACTIVE_STATE_CLASS}`,
        secondary: `${ACTION_CLASS} ${ACTIVE_STATE_CLASS}`,
        // Text buttons become action buttons (compound variant below); icon-only buttons in lists
        // (close, row menus) stay quiet unless they are a chosen toggle.
        ghost: `hover:bg-accent hover:text-accent-foreground border border-transparent ${ACTIVE_STATE_CLASS}`,
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-8 px-3',
        sm: 'h-7 px-2.5 text-xs',
        lg: 'h-9 px-4',
        icon: 'size-8',
        'icon-sm': 'size-7',
      },
    },
    compoundVariants: [
      { variant: 'ghost', size: ['default', 'sm', 'lg'], className: ACTION_CLASS },
    ],
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'button';
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}
