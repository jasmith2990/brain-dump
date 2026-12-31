import type { Modifier } from '@dnd-kit/core';

/**
 * Keeps a dragged row inside its own list. It would stretch the scroll area otherwise, and
 * holding it near the edge would go on scrolling into nothing.
 */
export const withinList: Modifier = ({ activatorEvent, draggingNodeRect, transform }) => {
  const list = activatorEvent?.target instanceof Element && activatorEvent.target.closest('ul');
  if (!list || !draggingNodeRect) return transform;
  // Measured each time, because the list moves while the page scrolls.
  const { top, bottom } = list.getBoundingClientRect();
  return { ...transform, y: Math.max(top - draggingNodeRect.top, Math.min(bottom - draggingNodeRect.bottom, transform.y)) };
};
