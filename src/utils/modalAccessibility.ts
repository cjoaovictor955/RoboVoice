const BODY_SCROLL_LOCK_COUNT_ATTRIBUTE = 'data-robovoice-modal-scroll-lock-count';
const BODY_SCROLL_PREVIOUS_OVERFLOW_ATTRIBUTE = 'data-robovoice-modal-previous-overflow';
const BODY_SCROLL_PREVIOUS_PRIORITY_ATTRIBUTE = 'data-robovoice-modal-previous-overflow-priority';

/**
 * Blocks background scrolling while one or more modal layers are open.
 * The counter prevents a nested confirmation from unlocking the page while
 * its parent modal is still mounted.
 */
export function lockBodyScroll(): () => void {
  if (typeof document === 'undefined') return () => undefined;

  const { body } = document;
  const currentLockCount = Math.max(
    0,
    Number.parseInt(body.getAttribute(BODY_SCROLL_LOCK_COUNT_ATTRIBUTE) ?? '0', 10) || 0,
  );

  if (currentLockCount === 0) {
    body.setAttribute(
      BODY_SCROLL_PREVIOUS_OVERFLOW_ATTRIBUTE,
      body.style.getPropertyValue('overflow'),
    );
    body.setAttribute(
      BODY_SCROLL_PREVIOUS_PRIORITY_ATTRIBUTE,
      body.style.getPropertyPriority('overflow'),
    );
    body.style.setProperty('overflow', 'hidden', 'important');
  }

  body.setAttribute(BODY_SCROLL_LOCK_COUNT_ATTRIBUTE, String(currentLockCount + 1));

  let released = false;
  return () => {
    if (released) return;
    released = true;

    const remainingLockCount = Math.max(
      0,
      (Number.parseInt(body.getAttribute(BODY_SCROLL_LOCK_COUNT_ATTRIBUTE) ?? '0', 10) || 0) - 1,
    );

    if (remainingLockCount > 0) {
      body.setAttribute(BODY_SCROLL_LOCK_COUNT_ATTRIBUTE, String(remainingLockCount));
      return;
    }

    const previousOverflow = body.getAttribute(BODY_SCROLL_PREVIOUS_OVERFLOW_ATTRIBUTE) ?? '';
    const previousPriority = body.getAttribute(BODY_SCROLL_PREVIOUS_PRIORITY_ATTRIBUTE) ?? '';

    if (previousOverflow) {
      body.style.setProperty('overflow', previousOverflow, previousPriority);
    } else {
      body.style.removeProperty('overflow');
    }

    body.removeAttribute(BODY_SCROLL_LOCK_COUNT_ATTRIBUTE);
    body.removeAttribute(BODY_SCROLL_PREVIOUS_OVERFLOW_ATTRIBUTE);
    body.removeAttribute(BODY_SCROLL_PREVIOUS_PRIORITY_ATTRIBUTE);
  };
}
