/**
 * @fileoverview FileVersionHistoryDrawer Component
 *
 * A slide-out drawer that displays file version history and change log.
 * Shows all versions of a file (grouped by file_group_id) and
 * a timeline of metadata changes from the change history system.
 */

import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  Box,
  Button,
  Drawer,
  IconButton,
  Typography,
  CircularProgress,
  Divider,
  Stack,
} from "@mui/material";
import { X, Clock, FileText } from "lucide-react";
import {
  FileMetadata,
  getFileVersionHistory,
} from "../../../../../application/repository/file.repository";
import {
  useEntityChangeHistory,
  EntityChangeHistoryEntry,
} from "../../../../../application/hooks/useEntityChangeHistory";
import Chip from "../../../../components/Chip";
import StatusBadge from "../StatusBadge";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import { text, palette as vwPalette, radiusPx } from "../../../../themes/palette";
import useFormattedDate from "../../../../../application/hooks/useFormattedDate";

dayjs.extend(relativeTime);

interface FileVersionHistoryDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  fileId: string | number | null;
}

const formatVersionDate = (
  dateStr: string | undefined,
  formatDate: ReturnType<typeof useFormattedDate>,
): string => {
  if (!dateStr) return "Unknown date";
  return formatDate(dateStr, { includeTime: true, separator: " at " });
};

const formatRelativeTime = (
  date: string,
  formatDate: ReturnType<typeof useFormattedDate>,
): string => {
  const now = dayjs();
  const target = dayjs(date);
  const diffMinutes = Math.abs(now.diff(target, "minute"));

  if (diffMinutes < 1) return "Just now";
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.abs(now.diff(target, "hour"));
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.abs(now.diff(target, "day"));
  if (diffDays < 7) return `${diffDays}d ago`;
  return formatDate(date);
};

const VERSIONS_PAGE_SIZE = 20;

export const FileVersionHistoryDrawer: React.FC<FileVersionHistoryDrawerProps> = ({
  isOpen,
  onClose,
  fileId,
}) => {
  const formatDate = useFormattedDate();
  const [versions, setVersions] = useState<FileMetadata[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [versionsError, setVersionsError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [totalVersions, setTotalVersions] = useState(0);

  const hasMore = versions.length < totalVersions;

  const numericFileId = useMemo(() => {
    if (!fileId) return undefined;
    const parsed = Number(fileId);
    return isNaN(parsed) ? undefined : parsed;
  }, [fileId]);

  // Fetch change history for this file
  const { data: historyData, isLoading: loadingHistory } = useEntityChangeHistory(
    isOpen ? "file" : undefined,
    isOpen ? numericFileId : undefined,
  );

  const history = useMemo(() => {
    if (!historyData) return [];
    return historyData.pages.flatMap((page) => page.data);
  }, [historyData]);

  // Group history entries by timestamp
  const groupedHistory = useMemo(() => {
    const groups: { [key: string]: EntityChangeHistoryEntry[] } = {};

    history.forEach((entry) => {
      if (entry.field_name) {
        const key = `${entry.changed_at}_${entry.action}_${entry.changed_by_user_id}`;
        if (!groups[key]) {
          groups[key] = [];
        }
        groups[key].push(entry);
      }
    });

    return Object.values(groups).sort((a, b) => {
      return new Date(b[0].changed_at).getTime() - new Date(a[0].changed_at).getTime();
    });
  }, [history]);

  // Reset + fetch first page when drawer opens or fileId changes.
  useEffect(() => {
    if (!isOpen || !fileId) {
      setVersions([]);
      setVersionsError(null);
      setPage(1);
      setTotalVersions(0);
      return;
    }

    let cancelled = false;

    const fetchFirstPage = async () => {
      setLoadingVersions(true);
      setVersionsError(null);
      try {
        const result = await getFileVersionHistory({
          id: String(fileId),
          page: 1,
          pageSize: VERSIONS_PAGE_SIZE,
        });
        if (!cancelled) {
          setVersions(result.versions);
          setTotalVersions(result.pagination.total);
          setPage(1);
        }
      } catch {
        if (!cancelled) {
          setVersionsError("Could not load version history");
          setVersions([]);
          setTotalVersions(0);
        }
      } finally {
        if (!cancelled) {
          setLoadingVersions(false);
        }
      }
    };

    fetchFirstPage();

    return () => {
      cancelled = true;
    };
  }, [isOpen, fileId]);

  const loadMore = useCallback(async () => {
    if (!fileId || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const nextPage = page + 1;
      const result = await getFileVersionHistory({
        id: String(fileId),
        page: nextPage,
        pageSize: VERSIONS_PAGE_SIZE,
      });
      setVersions((prev) => [...prev, ...result.versions]);
      setTotalVersions(result.pagination.total);
      setPage(nextPage);
    } catch {
      setVersionsError("Could not load more versions");
    } finally {
      setLoadingMore(false);
    }
  }, [fileId, page, hasMore, loadingMore]);

  const currentFile = useMemo(() => {
    return versions.find((v) => String(v.id) === String(fileId));
  }, [versions, fileId]);

  return (
    <Drawer
      anchor="right"
      open={isOpen}
      onClose={onClose}
      slotProps={{
        paper: {
          sx: {
            width: { xs: "100%", sm: 440 },
            maxWidth: "100%",
          },
        },
      }}
    >
      {/* Header */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "16px 20px",
          borderBottom: `1px solid ${vwPalette.border.light}`,
        }}
      >
        <Box>
          <Typography
            sx={{
              fontSize: 16,
              fontWeight: 600,
              color: vwPalette.text.primary,
            }}
          >
            Version history
          </Typography>
          {currentFile && (
            <Typography
              sx={{
                fontSize: 12,
                color: "text.icon",
                mt: 0.5,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                maxWidth: 320,
              }}
            >
              {currentFile.filename}
            </Typography>
          )}
        </Box>
        <IconButton onClick={onClose} size="small">
          <X size={18} />
        </IconButton>
      </Box>

      {/* Content */}
      <Box
        sx={{
          flex: 1,
          overflow: "auto",
          padding: "16px 20px",
        }}
      >
        {/* Versions Section */}
        <Typography
          sx={{
            fontSize: 12,
            fontWeight: 600,
            color: "text.secondary",
            textTransform: "uppercase",
            letterSpacing: "0.05em",
            mb: 1.5,
          }}
        >
          Versions
        </Typography>

        {loadingVersions ? (
          <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
            <CircularProgress size={24} />
          </Box>
        ) : versionsError ? (
          <Box
            sx={{
              padding: "12px",
              backgroundColor: vwPalette.accent.red.bg,
              borderRadius: radiusPx.sm,
              border: `1px solid ${vwPalette.status.error.border}`,
              mb: 2,
            }}
          >
            <Typography sx={{ fontSize: 12, color: vwPalette.status.error.text }}>
              {versionsError}
            </Typography>
          </Box>
        ) : versions.length === 0 ? (
          <Box
            sx={{
              padding: "16px",
              textAlign: "center",
              mb: 2,
            }}
          >
            <FileText size={24} color={text.muted} />
            <Typography sx={{ fontSize: 12, color: "text.icon", mt: 1 }}>
              No other versions found
            </Typography>
          </Box>
        ) : (
          <Stack spacing={0} sx={{ mb: 2 }}>
            {versions.map((version, index) => {
              const isCurrent = String(version.id) === String(fileId);
              return (
                <Box
                  key={version.id}
                  sx={{
                    "padding": "10px 12px",
                    "borderRadius": radiusPx.sm,
                    "backgroundColor": isCurrent ? vwPalette.status.success.bg : "transparent",
                    "border": isCurrent
                      ? `1px solid ${vwPalette.status.success.border}`
                      : "1px solid transparent",
                    "&:hover": {
                      backgroundColor: isCurrent
                        ? vwPalette.status.success.bg
                        : "background.accent",
                    },
                    "position": "relative",
                  }}
                >
                  {/* Timeline connector */}
                  {index < versions.length - 1 && (
                    <Box
                      sx={{
                        position: "absolute",
                        left: 20,
                        bottom: -1,
                        width: 1,
                        height: 8,
                        backgroundColor: vwPalette.border.light,
                      }}
                    />
                  )}

                  <Stack
                    direction="row"
                    spacing={1.5}
                    sx={{
                      alignItems: "center",
                    }}
                  >
                    <Box
                      sx={{
                        width: 8,
                        height: 8,
                        borderRadius: "50%",
                        backgroundColor: isCurrent ? vwPalette.status.success.text : "border.dark",
                        flexShrink: 0,
                      }}
                    />
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Stack
                        direction="row"
                        spacing={1}
                        sx={{
                          alignItems: "center",
                          mb: 0.25,
                        }}
                      >
                        <Typography
                          sx={{
                            fontSize: 13,
                            fontWeight: isCurrent ? 600 : 400,
                            color: "text.secondary",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {version.filename}
                        </Typography>
                        {isCurrent && (
                          <Typography
                            sx={{
                              fontSize: 10,
                              fontWeight: 500,
                              color: vwPalette.status.success.text,
                              backgroundColor: vwPalette.status.success.bg,
                              padding: "1px 6px",
                              borderRadius: radiusPx.sm,
                              border: `1px solid ${vwPalette.status.success.border}`,
                              whiteSpace: "nowrap",
                            }}
                          >
                            Current
                          </Typography>
                        )}
                      </Stack>
                      <Stack
                        direction="row"
                        spacing={1}
                        sx={{
                          alignItems: "center",
                        }}
                      >
                        <Chip
                          label={`v${version.version || "1.0"}`}
                          variant={
                            version.review_status === "approved"
                              ? "success"
                              : version.review_status === "superseded"
                                ? "default"
                                : "info"
                          }
                          uppercase={false}
                        />
                        {version.review_status && (
                          <StatusBadge status={version.review_status} size="small" />
                        )}
                      </Stack>
                      <Stack
                        direction="row"
                        spacing={0.5}
                        sx={{
                          alignItems: "center",
                          mt: 0.5,
                        }}
                      >
                        <Clock size={10} color={text.muted} />
                        <Typography sx={{ fontSize: 11, color: "text.muted" }}>
                          {formatVersionDate(version.upload_date, formatDate)}
                        </Typography>
                      </Stack>
                      {version.uploader_name && (
                        <Typography sx={{ fontSize: 11, color: "text.muted", mt: 0.25 }}>
                          by {version.uploader_name} {version.uploader_surname}
                        </Typography>
                      )}
                    </Box>
                  </Stack>
                </Box>
              );
            })}
          </Stack>
        )}

        {hasMore && (
          <Box sx={{ mt: 1.5, display: "flex", justifyContent: "center" }}>
            <Button
              variant="text"
              size="small"
              onClick={loadMore}
              disabled={loadingMore}
              sx={{ fontSize: 12, textTransform: "none" }}
            >
              {loadingMore
                ? "Loading…"
                : `Load more (${totalVersions - versions.length} remaining)`}
            </Button>
          </Box>
        )}

        <Divider sx={{ my: 2 }} />

        {/* Change History Section */}
        <Typography
          sx={{
            fontSize: 12,
            fontWeight: 600,
            color: "text.secondary",
            textTransform: "uppercase",
            letterSpacing: "0.05em",
            mb: 1.5,
          }}
        >
          Change history
        </Typography>

        {loadingHistory ? (
          <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
            <CircularProgress size={24} />
          </Box>
        ) : groupedHistory.length === 0 ? (
          <Box
            sx={{
              padding: "16px",
              textAlign: "center",
            }}
          >
            <Clock size={24} color={text.muted} />
            <Typography sx={{ fontSize: 12, color: "text.icon", mt: 1 }}>
              No changes recorded yet
            </Typography>
          </Box>
        ) : (
          <Stack spacing={1.5}>
            {groupedHistory.map((group) => {
              const entry = group[0];
              const userName =
                entry.user_name && entry.user_surname
                  ? `${entry.user_name} ${entry.user_surname}`
                  : entry.user_email || "Unknown user";

              return (
                <Box
                  key={`${entry.changed_at}_${entry.id}`}
                  sx={{
                    padding: "10px 12px",
                    backgroundColor: "background.accent",
                    borderRadius: radiusPx.sm,
                    border: `1px solid ${vwPalette.background.hover}`,
                  }}
                >
                  <Stack
                    direction="row"
                    sx={{
                      justifyContent: "space-between",
                      alignItems: "center",
                      mb: 0.5,
                    }}
                  >
                    <Typography sx={{ fontSize: 12, fontWeight: 500, color: "text.secondary" }}>
                      {userName}
                    </Typography>
                    <Typography sx={{ fontSize: 10, color: "text.muted" }}>
                      {formatRelativeTime(entry.changed_at, formatDate)}
                    </Typography>
                  </Stack>
                  <Typography sx={{ fontSize: 11, color: "text.icon", mb: 0.5 }}>
                    {entry.action === "created" && "Created this file"}
                    {entry.action === "updated" &&
                      `Updated ${group.length} field${group.length > 1 ? "s" : ""}`}
                    {entry.action === "deleted" && "Deleted this file"}
                  </Typography>
                  {entry.action === "updated" && (
                    <Stack spacing={0.5}>
                      {group.map((change) => (
                        <Stack
                          key={change.id}
                          direction="row"
                          spacing={1}
                          sx={{
                            alignItems: "center",
                          }}
                        >
                          <Typography
                            sx={{
                              fontSize: 10,
                              color: "text.muted",
                              fontWeight: 500,
                              minWidth: 60,
                            }}
                          >
                            {change.field_name}
                          </Typography>
                          {change.old_value && change.old_value !== "-" && (
                            <Typography
                              sx={{
                                fontSize: 10,
                                color: vwPalette.status.error.text,
                                textDecoration: "line-through",
                                maxWidth: 100,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {change.old_value}
                            </Typography>
                          )}
                          {change.old_value &&
                            change.old_value !== "-" &&
                            change.new_value &&
                            change.new_value !== "-" && (
                              <Typography sx={{ fontSize: 10, color: "text.muted" }}>→</Typography>
                            )}
                          {change.new_value && change.new_value !== "-" && (
                            <Typography
                              sx={{
                                fontSize: 10,
                                color: vwPalette.status.success.text,
                                fontWeight: 500,
                                maxWidth: 100,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {change.new_value}
                            </Typography>
                          )}
                        </Stack>
                      ))}
                    </Stack>
                  )}
                </Box>
              );
            })}
          </Stack>
        )}
      </Box>
    </Drawer>
  );
};

export default FileVersionHistoryDrawer;
