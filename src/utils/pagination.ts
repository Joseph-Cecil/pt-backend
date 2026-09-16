import { Request } from "express";

/**
 * Shared list bounds.
 *
 * Several endpoints returned an entire collection on every request. On the
 * mobile connections this app targets, an unbounded list is what makes a
 * dashboard feel broken long before the server notices.
 */
export const DEFAULT_LIMIT = 25;
export const MAX_LIMIT = 200;

export const getPagination = (req: Request, defaultLimit = DEFAULT_LIMIT) => {
  const page = Math.max(1, parseInt(req.query.page as string) || 1);
  const limit = Math.min(
    MAX_LIMIT,
    Math.max(1, parseInt(req.query.limit as string) || defaultLimit)
  );
  return { page, limit, skip: (page - 1) * limit };
};

export const buildPagination = (total: number, page: number, limit: number) => ({
  total,
  page,
  pages: Math.max(1, Math.ceil(total / limit)),
  limit,
});
