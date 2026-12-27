import { useEffect, useRef, useState } from 'react';

/** Whether the table inside `tableSection` is wider than what shows of it, while it has rows. */
export function useOverflowCue(hasRows: boolean) {
  const tableSection = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const table = tableSection.current?.querySelector('table');
    // Cloudscape puts the table directly inside the part that scrolls.
    const scrollPane = table?.parentElement;
    if (!hasRows || !table || !scrollPane) return;
    const measure = () => setOverflows(scrollPane.scrollWidth > scrollPane.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    observer.observe(scrollPane);
    return () => observer.disconnect();
  }, [hasRows]);

  return { tableSection, overflows: hasRows && overflows };
}
