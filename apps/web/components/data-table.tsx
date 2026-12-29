import { cn } from '@kf/ui';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import type { ReactNode } from 'react';

export interface Column<T> {
  readonly id: string;
  readonly label: ReactNode;
  readonly cell: (row: T) => ReactNode;
  /** Numbers line up at the end of the column. */
  readonly numeric?: boolean;
  /** Its own text says what it is, so a phone needs no label beside it. */
  readonly plain?: boolean;
  /** Set on a column that can order the table: how it does now, and what a click does. */
  readonly sort?: {
    readonly now: 'ascending' | 'descending' | 'none';
    readonly onClick: () => void;
  };
}

interface DataTableProps<T> {
  readonly caption: string;
  readonly columns: readonly Column<T>[];
  readonly rows: readonly T[];
  readonly rowKey: (row: T) => string;
  readonly rowClassName?: (row: T) => string | false;
}

/**
 * A table that becomes a list of cards on a phone (Design §14). The first column
 * names the row. The roles stay when CSS turns the table into blocks, which would
 * drop them.
 */
export function DataTable<T>({ caption, columns, rows, rowKey, rowClassName }: DataTableProps<T>) {
  return (
    <table
      role="table"
      className="block w-full rounded-md border border-default bg-surface shadow-1 md:table md:border-collapse"
    >
      <caption className="sr-only">{caption}</caption>
      <thead role="rowgroup" className="sr-only md:not-sr-only md:table-header-group">
        <tr role="row" className="border-b border-default text-body-sm text-secondary">
          {columns.map(({ id, label, numeric, sort }) => (
            <th
              key={id}
              role="columnheader"
              scope="col"
              {...(sort ? { 'aria-sort': sort.now } : {})}
              className={cn('px-4 py-3 font-medium', numeric ? 'text-end' : 'text-start')}
            >
              {sort ? (
                <>
                  {/* A phone shows no header, so the page orders the cards another way there. */}
                  <span className="md:hidden">{label}</span>
                  <button
                    type="button"
                    onClick={sort.onClick}
                    className="focus-ring hidden min-h-touch items-center gap-1 rounded-sm md:inline-flex"
                  >
                    {label}
                    {sort.now === 'none' ? (
                      <ChevronsUpDown aria-hidden className="size-4" />
                    ) : sort.now === 'ascending' ? (
                      <ArrowUp aria-hidden className="size-4" />
                    ) : (
                      <ArrowDown aria-hidden className="size-4" />
                    )}
                  </button>
                </>
              ) : (
                label
              )}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup" className="block md:table-row-group">
        {rows.map((row) => (
          <tr
            key={rowKey(row)}
            role="row"
            className={cn(
              'block border-b border-default p-4 last:border-b-0 md:table-row md:p-0',
              rowClassName?.(row),
            )}
          >
            {columns.map(({ id, label, cell, numeric, plain }, index) => {
              const Cell = index === 0 ? 'th' : 'td';
              return (
                <Cell
                  key={id}
                  role={index === 0 ? 'rowheader' : 'cell'}
                  {...(index === 0 ? { scope: 'row' as const } : {})}
                  className={cn(
                    'flex items-center justify-between gap-4 py-1 text-start md:table-cell md:px-4 md:py-3',
                    index === 0 ? 'font-medium' : 'font-regular',
                    numeric && 'md:text-end',
                  )}
                >
                  {plain || index === 0 ? null : (
                    // The column header says it already, and is read out with the cell.
                    <span aria-hidden className="text-body-sm text-secondary md:hidden">
                      {label}
                    </span>
                  )}
                  {cell(row)}
                </Cell>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
