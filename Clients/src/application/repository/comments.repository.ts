import { AxiosProgressEvent } from "axios";
import { apiServices } from "../../infrastructure/api/networkServices";

export interface CommentItem {
  id: number;
  table_id?: string;
  row_id?: string | number;
  message: string;
  user_id?: number;
  user_name?: string;
  user_surname?: string;
  created_at?: string;
  updated_at?: string;
  [key: string]: unknown;
}

export interface CommentsPage {
  comments: CommentItem[];
  total?: number;
  page?: number;
  limit?: number;
  [key: string]: unknown;
}

export interface CommentFile {
  id: number;
  filename: string;
  size?: number;
  mimetype?: string;
  comment_id?: number | null;
  [key: string]: unknown;
}

export interface CommentReaction {
  emoji: string;
  count?: number;
  user_ids?: number[];
  [key: string]: unknown;
}

/**
 * Get all comments for a specific table row
 */
export async function getCommentsByTableRow({
  tableId,
  rowId,
  page = 1,
  limit = 50,
  signal,
}: {
  tableId: string;
  rowId: string | number;
  page?: number;
  limit?: number;
  signal?: AbortSignal;
}): Promise<CommentsPage | CommentItem[]> {
  const response = await apiServices.get<CommentsPage | CommentItem[]>(
    `/comments/${tableId}/${rowId}?page=${page}&limit=${limit}`,
    { signal },
  );
  return response.data;
}

/**
 * Create a new comment
 */
export async function createComment({
  tableId,
  rowId,
  message,
}: {
  tableId: string;
  rowId: string | number;
  message: string;
}): Promise<CommentItem> {
  const response = await apiServices.post<CommentItem>("/comments", {
    tableId,
    rowId,
    message,
  });
  return response.data;
}

/**
 * Update a comment
 */
export async function updateComment({
  commentId,
  message,
}: {
  commentId: number;
  message: string;
}): Promise<CommentItem> {
  const response = await apiServices.put<CommentItem>(`/comments/${commentId}`, {
    message,
  });
  return response.data;
}

/**
 * Delete a comment
 */
export async function deleteComment({
  commentId,
}: {
  commentId: number;
}): Promise<{ message?: string }> {
  const response = await apiServices.delete<{ message?: string }>(`/comments/${commentId}`);
  return response.data;
}

/**
 * Get all files for a specific table row
 */
export async function getFilesByTableRow({
  tableId,
  rowId,
  signal,
}: {
  tableId: string;
  rowId: string | number;
  signal?: AbortSignal;
}): Promise<CommentFile[]> {
  const response = await apiServices.get<CommentFile[]>(`/comments/${tableId}/${rowId}/files`, {
    signal,
  });
  return response.data;
}

/**
 * Upload a file
 */
export async function uploadFile({
  tableId,
  rowId,
  file,
  commentId,
  onProgress,
}: {
  tableId: string;
  rowId: string | number;
  file: File;
  commentId?: number;
  onProgress?: (progress: number) => void;
}): Promise<CommentFile> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("tableId", tableId);
  formData.append("rowId", rowId.toString());
  if (commentId) {
    formData.append("commentId", commentId.toString());
  }

  const response = await apiServices.post<CommentFile>("/comments/files", formData, {
    headers: {
      "Content-Type": "multipart/form-data",
    },
    onUploadProgress: (progressEvent: AxiosProgressEvent) => {
      if (onProgress && progressEvent.total) {
        const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
        onProgress(percentCompleted);
      }
    },
  });
  return response.data;
}

/**
 * Download a file
 */
export async function downloadFile({ fileId }: { fileId: string }): Promise<Blob> {
  const response = await apiServices.get(`/comments/files/${fileId}/download`, {
    responseType: "blob",
  });
  return response.data as Blob;
}

/**
 * Delete a file
 */
export async function deleteFile({ fileId }: { fileId: string }): Promise<{ message?: string }> {
  const response = await apiServices.delete<{ message?: string }>(`/comments/files/${fileId}`);
  return response.data;
}

/**
 * Add a reaction to a comment
 */
export async function addReaction({
  commentId,
  emoji,
}: {
  commentId: string;
  emoji: string;
}): Promise<CommentReaction> {
  const response = await apiServices.post<CommentReaction>(`/comments/${commentId}/reactions`, {
    emoji,
  });
  return response.data;
}

/**
 * Remove a reaction from a comment
 */
export async function removeReaction({
  commentId,
  emoji,
}: {
  commentId: string;
  emoji: string;
}): Promise<CommentReaction> {
  const response = await apiServices.delete<CommentReaction>(
    `/comments/${commentId}/reactions/${encodeURIComponent(emoji)}`,
  );
  return response.data;
}

/**
 * Get comment and file counts for all rows in a table
 */
export async function getTableCounts({
  tableId,
  signal,
}: {
  tableId: string;
  signal?: AbortSignal;
}): Promise<Record<string, { unreadCount: number; fileCount: number }>> {
  const response = await apiServices.get(`/comments/${tableId}/counts`, {
    signal,
  });
  // Backend returns { message: "OK", data: counts }, so we need response.data.data
  const data = response.data as {
    data?: Record<string, { unreadCount: number; fileCount: number }>;
  };
  return (
    data.data || (data as unknown as Record<string, { unreadCount: number; fileCount: number }>)
  );
}

/**
 * Mark messages as read for a specific table row
 */
export async function markAsRead({
  tableId,
  rowId,
}: {
  tableId: string;
  rowId: string | number;
}): Promise<{ message?: string }> {
  const response = await apiServices.post<{ message?: string }>("/comments/mark-read", {
    tableId,
    rowId: rowId.toString(),
  });
  return response.data;
}
