import { useRef, type RefObject } from 'react';

/**
 * The idempotency key of a form. Sending the same content twice, after an answer
 * that got lost, does the work once. Changed content is another request.
 */
export function useRequestKey(): { key: RefObject<string>; onInput: () => void } {
  const key = useRef('');
  key.current ||= crypto.randomUUID();
  return {
    key,
    onInput: () => {
      key.current = crypto.randomUUID();
    },
  };
}
