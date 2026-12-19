import type { ReactNode } from 'react';

export interface Column<T> {
  key: string;
  header: ReactNode;
  render?: (row: T) => ReactNode;
  align?: 'left' | 'right' | 'center';
  className?: string;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  empty?: ReactNode;
  loading?: boolean;
  loadingLabel?: string;
  caption?: string;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty = 'Belum ada data.',
  loading = false,
  loadingLabel = 'Memuat data…',
  caption,
}: DataTableProps<T>) {
  const alignClass = (align: Column<T>['align']) =>
    align === 'right' ? 'kk-table-right' : align === 'center' ? 'kk-table-center' : undefined;

  if (loading) {
    return (
      <div className="kk-table-loading" role="status">
        <span className="kk-spinner kk-spinner-sm" aria-hidden="true" />
        {loadingLabel}
      </div>
    );
  }

  return (
    <div className="kk-table-wrap">
      <table className="kk-table">
        {caption ? <caption className="kk-sr-only">{caption}</caption> : null}
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" className={alignClass(column.align)}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td className="kk-table-empty" colSpan={columns.length}>
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((column) => (
                  <td key={column.key} className={[alignClass(column.align), column.className].filter(Boolean).join(' ') || undefined}>
                    {column.render ? column.render(row) : String((row as Record<string, unknown>)[column.key] ?? '')}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
