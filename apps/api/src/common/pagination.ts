import { PaginationQueryDto } from './dto/pagination-query.dto';

export type PaginationMetadata = {
  page: number;
  pageSize: number;
  totalRecords: number;
  totalPages: number;
};

export function paginationSkip(query: Partial<PaginationQueryDto>): number {
  return ((query.page ?? 1) - 1) * (query.pageSize ?? 25);
}

export function withPagination<T>(data: T[], totalRecords: number, query: Partial<PaginationQueryDto>) {
  return {
    data,
    pagination: {
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 25,
      totalRecords,
      totalPages: Math.ceil(totalRecords / (query.pageSize ?? 25))
    } satisfies PaginationMetadata
  };
}
