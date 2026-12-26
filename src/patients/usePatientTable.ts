import {
  functionalUpdate,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import {
  pageSize,
  type Action,
  type Page,
  type Search,
  type Summary,
} from "../types";

const columns: ColumnDef<Summary>[] = [
  { accessorKey: "name", sortDescFirst: false },
];
const empty: Summary[] = [];

// WASM owns ordering and paging, and only sends one page to the browser.
export function usePatientTable(
  page: Page | undefined,
  criteria: Search,
  send: (action: Action) => void,
) {
  const pagination = { pageIndex: criteria.offset / pageSize, pageSize };
  const sorting: SortingState = [{ id: "name", desc: criteria.descending }];
  return useReactTable({
    data: page?.rows ?? empty,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
    rowCount: page?.count ?? 0,
    state: { pagination, sorting },
    manualPagination: true,
    manualSorting: true,
    enableSortingRemoval: false,
    onPaginationChange: (update) => {
      const next = functionalUpdate(update, pagination);
      send({ ...criteria, type: "page", offset: next.pageIndex * pageSize });
    },
    onSortingChange: (update) => {
      const sort = functionalUpdate(update, sorting);
      send({
        ...criteria,
        type: "page",
        offset: 0,
        descending: sort[0]?.desc ?? false,
      });
    },
  });
}
