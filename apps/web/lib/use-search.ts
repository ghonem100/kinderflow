import { useEffect, useState } from 'react';

const TYPING_PAUSE_MS = 300;
/** The API refuses a shorter search. */
const MIN_SEARCH = 2;

/** Text for `q`: sent after a pause in typing, and only once it is long enough. */
export function useSearch() {
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const { length } = [...typed.trim()];

  useEffect(() => {
    const text = typed.trim();
    const timer = setTimeout(
      () => setSearch([...text].length >= MIN_SEARCH ? text : ''),
      TYPING_PAUSE_MS,
    );
    return () => clearTimeout(timer);
  }, [typed]);

  return {
    typed,
    setTyped,
    search,
    tooShort: length > 0 && length < MIN_SEARCH,
    clear: () => {
      setTyped('');
      setSearch('');
    },
  };
}
