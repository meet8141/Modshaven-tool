'use client';

import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { useEffect, type ReactNode } from 'react';

/** Material 3 emphasized decelerate curve for smooth entrances and transitions. */
export const M3_EMPHASIZED_EASE = [0.05, 0.7, 0.1, 1] as const;

/** Snappy Material 3 spring for pill indicators and tactile controls. */
export const M3_PILL_SPRING = {
  type: 'spring',
  stiffness: 420,
  damping: 34,
  mass: 0.85,
} as const;

/** Root motion config respecting user prefers-reduced-motion settings. */
export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

/** Smooth page entrance transition rendered by app/template.tsx on route changes. */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: M3_EMPHASIZED_EASE }}
      className="min-h-full"
    >
      {children}
    </motion.div>
  );
}

/** Smooth height/opacity reveal for contextual toolbars, warnings, and selection bars. */
export function AnimatedPresenceBar({
  show,
  children,
  className = '',
}: {
  show: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.2, ease: M3_EMPHASIZED_EASE }}
          className={`overflow-hidden ${className}`}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Accessible Material 3 animated modal dialog with backdrop fade and Escape-to-close. */
export function AnimatedModal({
  open,
  onClose,
  ariaLabel,
  disableClose = false,
  maxWidthClass = 'max-w-md',
  surfaceClassName = 'border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] p-6',
  children,
}: {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  disableClose?: boolean;
  maxWidthClass?: string;
  surfaceClassName?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open || disableClose) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, disableClose, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          onClick={() => {
            if (!disableClose) onClose();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.22, ease: M3_EMPHASIZED_EASE }}
            onClick={(event) => event.stopPropagation()}
            className={`w-full rounded-[28px] shadow-2xl ${maxWidthClass} ${surfaceClassName}`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

