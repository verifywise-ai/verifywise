import React, { useCallback, useMemo, useState, useEffect, useRef } from "react";
import { Command } from "cmdk";
import { useNavigate, useLocation } from "react-router";
import { Box, Typography, CircularProgress, Button } from "@mui/material";
import * as Dialog from "@radix-ui/react-dialog";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";
import {
  Search,
  FolderTree,
  Flag,
  Building2,
  GitBranch,
  AlertTriangle,
  GraduationCap,
  FileText,
  Brain,
  Shield,
  AlertCircle,
  Clock,
  X,
  ArrowUp,
  ArrowDown,
  CornerDownLeft,
  ChevronRight,
  FlaskConical,
  Filter,
  LucideIcon,
} from "lucide-react";
import { useAuth } from "../../../application/hooks/useAuth";
import { useMyPermissions } from "../../../application/hooks/useMyPermissions";
import commandRegistry from "../../../application/commands/registry";
import CommandActionHandler, {
  CommandActionHandlers,
} from "../../../application/commands/actionHandler";
import { Command as CommandType, CommandContext } from "../../../application/commands/types";
import { useWiseSearch, getEntityDisplayName } from "../../../application/hooks/useWiseSearch";
import { SearchResult } from "../../../application/types/search.types";
import "./styles.css";
import { background, palette as vwPalette, radiusPx } from "../../themes/palette";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// localStorage key for tracking if user has dismissed the welcome banner
const WISE_SEARCH_WELCOME_DISMISSED_KEY = "verifywise_wise_search_welcome_dismissed";

const FILTER_LISTBOX_ID = "command-palette-review-status-listbox";

const REVIEW_STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "draft", label: "Draft" },
  { value: "pending_review", label: "Pending review" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "expired", label: "Expired" },
  { value: "superseded", label: "Superseded" },
] as const;

const getFilterOptionId = (value: string) => `command-palette-review-status-${value || "all"}`;

const indexOfReviewStatus = (reviewStatus: string) => {
  const index = REVIEW_STATUS_OPTIONS.findIndex((option) => option.value === reviewStatus);
  return index >= 0 ? index : 0;
};

// Map entity types to icons
const ENTITY_ICONS: Record<string, LucideIcon> = {
  projects: FolderTree,
  tasks: Flag,
  vendors: Building2,
  vendor_risks: AlertTriangle,
  model_inventories: GitBranch,
  evidence_hub: FileText,
  project_risks: AlertTriangle,
  file_manager: FileText,
  policy_manager: Shield,
  policy_templates: FileText,
  ai_trust_center_resources: Brain,
  ai_trust_center_subprocessors: Building2,
  training_registar: GraduationCap,
  incident_management: AlertCircle,
  deepeval_projects: FlaskConical,
};

// Welcome banner component
function WiseSearchWelcomeBanner({ onDismiss }: { onDismiss: () => void }) {
  return (
    <Box
      className="wise-search-banner"
      sx={{
        background: `linear-gradient(135deg, ${vwPalette.text.primary} 0%, ${vwPalette.text.secondary} 100%)`,
        borderRadius: radiusPx.lg,
        padding: "16px 20px",
        margin: "8px",
        marginBottom: "12px",
        position: "relative",
        overflow: "hidden",
      }}
    >
      {/* Decorative gradient blob */}
      <Box
        sx={{
          position: "absolute",
          top: -20,
          right: -20,
          width: 100,
          height: 100,
          borderRadius: "50%",
          background: "radial-gradient(circle, rgba(19, 113, 91, 0.3) 0%, transparent 70%)",
          pointerEvents: "none",
        }}
      />

      <Box sx={{ display: "flex", alignItems: "flex-start", gap: 2 }}>
        <Box sx={{ flex: 1 }}>
          <Typography
            sx={{
              fontSize: "15px",
              fontWeight: 600,
              color: `${background.main}`,
              letterSpacing: "-0.01em",
              mb: 2,
            }}
          >
            Wise Search
          </Typography>

          <Typography
            sx={{
              fontSize: "13px",
              color: "rgba(255, 255, 255, 0.7)",
              lineHeight: 1.5,
              mb: 3,
            }}
          >
            Search across all projects, tasks, vendors, policies, and more in your workspace. Start
            typing to find anything instantly.
          </Typography>

          <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
            <Button
              onClick={onDismiss}
              size="small"
              sx={{
                "backgroundColor": "rgba(255, 255, 255, 0.1)",
                "color": `${background.main}`,
                "fontSize": "12px",
                "fontWeight": 500,
                "padding": "6px 16px",
                "borderRadius": radiusPx.sm,
                "textTransform": "none",
                "&:hover": {
                  backgroundColor: "rgba(255, 255, 255, 0.15)",
                },
              }}
            >
              Got it
            </Button>
          </Box>
        </Box>

        <Box
          component="button"
          onClick={onDismiss}
          sx={{
            "background": "none",
            "border": "none",
            "padding": "4px",
            "cursor": "pointer",
            "display": "flex",
            "alignItems": "center",
            "justifyContent": "center",
            "borderRadius": radiusPx.sm,
            "color": "rgba(255, 255, 255, 0.5)",
            "&:hover": {
              backgroundColor: "rgba(255, 255, 255, 0.1)",
              color: `${background.main}`,
            },
          }}
          aria-label="Dismiss welcome message"
        >
          <X size={16} />
        </Box>
      </Box>
    </Box>
  );
}

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { userRoleName } = useAuth();
  const { permissions } = useMyPermissions();

  // Detect if user is on Mac for keyboard shortcuts
  const isMac = useMemo(() => {
    if (typeof navigator !== "undefined") {
      return (
        navigator.platform?.toLowerCase().includes("mac") ||
        navigator.userAgent?.toLowerCase().includes("mac")
      );
    }
    return false;
  }, []);

  // Track if welcome banner should be shown
  const [showWelcomeBanner, setShowWelcomeBanner] = useState(false);

  // Check localStorage on mount to see if user has dismissed the banner
  useEffect(() => {
    const dismissed = localStorage.getItem(WISE_SEARCH_WELCOME_DISMISSED_KEY);
    if (!dismissed) {
      setShowWelcomeBanner(true);
    }
  }, []);

  // Handler to dismiss the welcome banner
  const handleDismissWelcome = useCallback(() => {
    setShowWelcomeBanner(false);
    localStorage.setItem(WISE_SEARCH_WELCOME_DISMISSED_KEY, "true");
  }, []);

  // Cycling hint text for the search input
  const SEARCH_HINTS = useMemo(
    () => [
      "Search for everything, everywhere...",
      "Search vendors, policies, tasks...",
      "Search review dates to find files by expiry...",
      "Find risks, incidents, training records...",
      "Search file names, tags, descriptions...",
      "Search model inventories, evidence hub...",
    ],
    [],
  );

  const [currentHintIndex, setCurrentHintIndex] = useState(0);
  const [hintVisible, setHintVisible] = useState(true);

  // Wise Search integration
  const {
    query: search,
    setQuery: setSearch,
    results: searchResults,
    flatResults,
    isLoading: isSearching,
    recentSearches,
    addToRecent,
    removeFromRecent,
    isSearchMode,
    reviewStatus,
    setReviewStatus,
  } = useWiseSearch();

  // Cycle through hints every 3.5 seconds when input is empty and palette is open
  useEffect(() => {
    if (!open || search) return;

    const interval = setInterval(() => {
      setHintVisible(false); // Start fade out
      setTimeout(() => {
        setCurrentHintIndex((prev) => (prev + 1) % SEARCH_HINTS.length);
        setHintVisible(true); // Fade in new hint
      }, 300); // Wait for fade-out to complete
    }, 3500);

    return () => clearInterval(interval);
  }, [open, search, SEARCH_HINTS]);

  // Reset hint index when palette opens
  useEffect(() => {
    if (open) {
      setCurrentHintIndex(0);
      setHintVisible(true);
    }
  }, [open]);

  const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);
  const [filterHighlightIndex, setFilterHighlightIndex] = useState(0);
  const filterDropdownRef = useRef<HTMLDivElement>(null);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);

  const closeFilterDropdown = useCallback(() => {
    setFilterDropdownOpen(false);
  }, []);

  const openFilterDropdown = useCallback(() => {
    setFilterHighlightIndex(indexOfReviewStatus(reviewStatus));
    setFilterDropdownOpen(true);
  }, [reviewStatus]);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(event.target as Node)) {
        closeFilterDropdown();
      }
    }
    if (filterDropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [filterDropdownOpen, closeFilterDropdown]);

  useEffect(() => {
    if (!filterDropdownOpen) {
      return;
    }
    const optionId = getFilterOptionId(REVIEW_STATUS_OPTIONS[filterHighlightIndex]?.value ?? "");
    document.getElementById(optionId)?.focus();
  }, [filterDropdownOpen, filterHighlightIndex]);

  // Create command context
  const commandContext: CommandContext = useMemo(
    () => ({
      currentPath: location.pathname,
      userRole: userRoleName || "Viewer",
      permissions,
      searchTerm: isSearchMode ? "" : search, // Only filter commands when not in search mode
    }),
    [location.pathname, userRoleName, permissions, search, isSearchMode],
  );

  // Get filtered commands
  const commands = useMemo(() => {
    return commandRegistry.getCommands(commandContext);
  }, [commandContext]);

  // Group commands by their group
  const groupedCommands = useMemo(() => {
    const groups = new Map();

    commands.forEach((command) => {
      const groupId = command.group.id;
      if (!groups.has(groupId)) {
        groups.set(groupId, {
          group: command.group,
          commands: [],
        });
      }
      groups.get(groupId).commands.push(command);
    });

    return Array.from(groups.values()).sort((a, b) => a.group.priority - b.group.priority);
  }, [commands]);

  // Group search results by entity type with deduplication
  const groupedSearchResults = useMemo(() => {
    return Object.entries(searchResults).map(([entityType, data]) => {
      // Deduplicate results by id within each entity type (supports both number and string IDs)
      const seenIds = new Set<number | string>();
      const uniqueResults = data.results.filter((result) => {
        if (seenIds.has(result.id)) {
          return false;
        }
        seenIds.add(result.id);
        return true;
      });
      return {
        entityType,
        displayName: getEntityDisplayName(entityType),
        results: uniqueResults,
        count: uniqueResults.length,
      };
    });
  }, [searchResults]);

  // Calculate actual total count after deduplication
  const actualTotalCount = useMemo(() => {
    return groupedSearchResults.reduce((sum, group) => sum + group.count, 0);
  }, [groupedSearchResults]);

  // Command action handlers
  const actionHandlers: CommandActionHandlers = useMemo(
    () => ({
      navigate: (path: string) => {
        navigate(path);
        onOpenChange(false);
      },

      modal: (_modalType: string) => {
        onOpenChange(false);
      },

      function: (funcName: string, params?: unknown) => {
        switch (funcName) {
          case "navigateToSettingsTab":
            navigate("/settings", { state: { activeTab: params } });
            break;
          default:
            break;
        }
        onOpenChange(false);
      },

      filter: (_filterConfig: unknown) => {
        onOpenChange(false);
      },

      export: (_exportType: string) => {
        onOpenChange(false);
      },
    }),
    [navigate, onOpenChange],
  );

  const actionHandler = useMemo(() => new CommandActionHandler(actionHandlers), [actionHandlers]);

  const handleCommandSelect = useCallback(
    (command: CommandType) => {
      actionHandler.execute(command.action);
    },
    [actionHandler],
  );

  const handleSearchResultSelect = useCallback(
    (result: SearchResult) => {
      // Add to recent searches
      addToRecent(search);

      // Special handling for file manager search results:
      // navigate with state so File Manager can open the preview panel.
      if (result.entityType === "file_manager") {
        navigate(result.route, { state: { previewFileId: result.id } });
      } else {
        // Default navigation for all other entities
        navigate(result.route);
      }

      onOpenChange(false);
    },
    [navigate, onOpenChange, addToRecent, search],
  );

  const handleRecentSearchClick = useCallback(
    (query: string) => {
      setSearch(query);
    },
    [setSearch],
  );

  const handleRemoveRecentSearch = useCallback(
    (e: React.MouseEvent, timestamp: number) => {
      e.stopPropagation();
      removeFromRecent(timestamp);
    },
    [removeFromRecent],
  );

  const handleFilterKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const lastIndex = REVIEW_STATUS_OPTIONS.length - 1;

      if (!filterDropdownOpen) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          e.stopPropagation();
          openFilterDropdown();
        }
        return;
      }

      switch (e.key) {
        case "Escape":
          e.preventDefault();
          e.stopPropagation();
          closeFilterDropdown();
          filterTriggerRef.current?.focus();
          break;
        case "Enter":
        case " ":
          e.stopPropagation();
          break;
        case "ArrowDown":
          e.preventDefault();
          e.stopPropagation();
          setFilterHighlightIndex((index) => (index >= lastIndex ? 0 : index + 1));
          break;
        case "ArrowUp":
          e.preventDefault();
          e.stopPropagation();
          setFilterHighlightIndex((index) => (index <= 0 ? lastIndex : index - 1));
          break;
        case "Home":
          e.preventDefault();
          e.stopPropagation();
          setFilterHighlightIndex(0);
          break;
        case "End":
          e.preventDefault();
          e.stopPropagation();
          setFilterHighlightIndex(lastIndex);
          break;
        default:
          break;
      }
    },
    [closeFilterDropdown, filterDropdownOpen, openFilterDropdown],
  );

  const handleFilterTriggerClick = useCallback(() => {
    if (filterDropdownOpen) {
      closeFilterDropdown();
      return;
    }
    openFilterDropdown();
  }, [closeFilterDropdown, filterDropdownOpen, openFilterDropdown]);

  const handleFilterOptionSelect = useCallback(
    (value: string) => {
      setReviewStatus(value);
      closeFilterDropdown();
      filterTriggerRef.current?.focus();
    },
    [closeFilterDropdown, setReviewStatus],
  );

  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(open);
  if (open && !wasOpenRef.current && typeof document !== "undefined") {
    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
  }
  wasOpenRef.current = open;

  // Reset search and filters when closing
  const handleOpenChange = useCallback(
    (newOpen: boolean) => {
      if (!newOpen) {
        setSearch("");
        setReviewStatus("");
        closeFilterDropdown();
      }
      onOpenChange(newOpen);
    },
    [closeFilterDropdown, onOpenChange, setSearch, setReviewStatus],
  );

  const handleDialogEscapeKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (!filterDropdownOpen) {
        return;
      }
      event.preventDefault();
      closeFilterDropdown();
      filterTriggerRef.current?.focus();
    },
    [closeFilterDropdown, filterDropdownOpen],
  );

  const handleDialogCloseAutoFocus = useCallback((event: Event) => {
    event.preventDefault();
    previouslyFocusedRef.current?.focus();
  }, []);

  // cmdk listens for Enter on the palette and runs the highlighted command.
  // Activate the button here so Enter and Space close the palette instead.
  const handleCloseButtonKeyDown = useCallback((event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.click();
  }, []);

  // Disable cmdk's built-in filtering when in search mode (we use server-side search)
  const shouldFilter = !isSearchMode;

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay />
        <Dialog.Content
          className="command-dialog"
          aria-modal="true"
          aria-describedby="command-palette-description"
          onEscapeKeyDown={handleDialogEscapeKeyDown}
          onCloseAutoFocus={handleDialogCloseAutoFocus}
        >
          <Dialog.Title asChild>
            <VisuallyHidden>Command Palette</VisuallyHidden>
          </Dialog.Title>
          <Command value="" onValueChange={() => {}} shouldFilter={shouldFilter}>
            <div className="command-dialog-content">
              <div id="command-palette-description" className="sr-only">
                Search for commands, navigate to pages, or perform actions using keyboard shortcuts.
                Use arrow keys to navigate, Enter to select, and Escape or the Close button to
                close.
              </div>

              <div className="command-input-wrapper">
                <Command.Input
                  value={search}
                  onValueChange={setSearch}
                  placeholder=""
                  className="command-input"
                  aria-label="Search commands"
                  aria-describedby="command-palette-help"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck="false"
                />
                {/* Cycling hint text overlay - visible only when input is empty */}
                {!search && (
                  <span
                    className={`command-input-hint ${hintVisible ? "hint-visible" : "hint-hidden"}`}
                    aria-hidden="true"
                  >
                    {SEARCH_HINTS[currentHintIndex]}
                  </span>
                )}
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="command-close-button"
                    aria-label="Close"
                    onKeyDown={handleCloseButtonKeyDown}
                  >
                    <X size={16} strokeWidth={1.5} />
                  </button>
                </Dialog.Close>
              </div>

              <div id="command-palette-help" className="sr-only">
                {isSearchMode
                  ? `${actualTotalCount} results found. Type to search across all data.`
                  : `${commands.length} commands available. Type to filter commands.`}
              </div>

              {/* Review Status Filter Bar */}
              <Box
                className="command-filter-bar"
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                  padding: "6px 12px",
                  borderTop: "1px solid",
                  borderTopColor: `var(--filter-border, ${vwPalette.border.light})`,
                  borderBottom: "1px solid",
                  borderBottomColor: `var(--filter-border, ${vwPalette.border.light})`,
                  background: `var(--filter-bg, ${vwPalette.background.alt})`,
                  minHeight: "36px",
                }}
              >
                <Filter size={14} color={vwPalette.text.accent} />
                <Typography
                  sx={{
                    fontSize: "12px",
                    color: vwPalette.text.accent,
                    whiteSpace: "nowrap",
                    userSelect: "none",
                  }}
                >
                  Evidence Status:
                </Typography>
                <Box
                  ref={filterDropdownRef}
                  sx={{ position: "relative" }}
                  onKeyDown={handleFilterKeyDown}
                >
                  <Box
                    ref={filterTriggerRef}
                    component="button"
                    type="button"
                    onClick={handleFilterTriggerClick}
                    className="command-filter-trigger"
                    sx={{
                      "display": "flex",
                      "alignItems": "center",
                      "gap": 0.5,
                      "background": reviewStatus ? "rgba(19, 113, 91, 0.1)" : "transparent",
                      "border": "1px solid",
                      "borderColor": reviewStatus ? "rgba(19, 113, 91, 0.3)" : "rgba(0,0,0,0.12)",
                      "borderRadius": radiusPx.sm,
                      "padding": "3px 8px",
                      "cursor": "pointer",
                      "fontSize": "12px",
                      "color": reviewStatus ? "brand.primary" : vwPalette.text.tertiary,
                      "fontWeight": reviewStatus ? 500 : 400,
                      "whiteSpace": "nowrap",
                      "transition": "all 0.15s ease",
                      "&:hover": {
                        borderColor: reviewStatus ? "rgba(19, 113, 91, 0.5)" : "rgba(0,0,0,0.25)",
                        background: reviewStatus ? "rgba(19, 113, 91, 0.15)" : "rgba(0,0,0,0.04)",
                      },
                    }}
                    aria-label="Filter by review status"
                    aria-expanded={filterDropdownOpen}
                    aria-haspopup="listbox"
                    aria-controls={FILTER_LISTBOX_ID}
                  >
                    {REVIEW_STATUS_OPTIONS.find((o) => o.value === reviewStatus)?.label ||
                      "All statuses"}
                    <ChevronRight
                      size={12}
                      style={{
                        transform: filterDropdownOpen ? "rotate(90deg)" : "rotate(0deg)",
                        transition: "transform 0.15s ease",
                      }}
                    />
                  </Box>

                  {/* Dropdown menu */}
                  {filterDropdownOpen && (
                    <Box
                      id={FILTER_LISTBOX_ID}
                      className="command-filter-dropdown"
                      role="listbox"
                      aria-label="Review status options"
                      aria-activedescendant={getFilterOptionId(
                        REVIEW_STATUS_OPTIONS[filterHighlightIndex]?.value ?? "",
                      )}
                      sx={{
                        position: "absolute",
                        top: "100%",
                        left: 0,
                        marginTop: "4px",
                        background: "var(--dropdown-bg, background.main)",
                        border: `1px solid var(--filter-border, ${vwPalette.border.light})`,
                        borderRadius: radiusPx.md,
                        boxShadow: "0 4px 12px rgba(0,0,0,0.1)",
                        zIndex: 10,
                        minWidth: "180px",
                        overflow: "hidden",
                        animation: "commandDialogFadeIn 0.1s ease-out",
                      }}
                    >
                      {REVIEW_STATUS_OPTIONS.map((option, index) => {
                        const isSelected = reviewStatus === option.value;
                        const isHighlighted = index === filterHighlightIndex;
                        return (
                          <Box
                            key={option.value}
                            id={getFilterOptionId(option.value)}
                            component="button"
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            tabIndex={isHighlighted ? 0 : -1}
                            onClick={() => handleFilterOptionSelect(option.value)}
                            className="command-filter-option"
                            sx={{
                              "display": "flex",
                              "alignItems": "center",
                              "width": "100%",
                              "padding": "8px 12px",
                              "border": "none",
                              "background": isHighlighted
                                ? "rgba(19, 113, 91, 0.12)"
                                : isSelected
                                  ? "rgba(19, 113, 91, 0.08)"
                                  : "transparent",
                              "cursor": "pointer",
                              "fontSize": "13px",
                              "color":
                                isSelected || isHighlighted
                                  ? "brand.primary"
                                  : vwPalette.text.tertiary,
                              "fontWeight": isSelected ? 500 : 400,
                              "textAlign": "left",
                              "transition": "all 0.1s ease",
                              "&:hover": {
                                background:
                                  isSelected || isHighlighted
                                    ? "rgba(19, 113, 91, 0.12)"
                                    : "rgba(0,0,0,0.04)",
                              },
                              "&:not(:last-child)": {
                                borderBottom: "1px solid",
                                borderBottomColor: `var(--filter-border, ${vwPalette.background.hover})`,
                              },
                            }}
                          >
                            {option.label}
                          </Box>
                        );
                      })}
                    </Box>
                  )}
                </Box>

                {/* Clear filter button - only shown when a filter is active */}
                {reviewStatus && (
                  <Box
                    component="button"
                    type="button"
                    onClick={() => {
                      setReviewStatus("");
                      closeFilterDropdown();
                    }}
                    sx={{
                      "display": "flex",
                      "alignItems": "center",
                      "justifyContent": "center",
                      "background": "none",
                      "border": "none",
                      "padding": "2px",
                      "cursor": "pointer",
                      "borderRadius": "3px",
                      "color": vwPalette.text.accent,
                      "&:hover": {
                        background: "rgba(0,0,0,0.06)",
                        color: vwPalette.text.tertiary,
                      },
                    }}
                    aria-label="Clear review status filter"
                  >
                    <X size={14} />
                  </Box>
                )}
              </Box>

              <Command.List className="command-list">
                {/* Welcome Banner - shown only for first-time users */}
                {showWelcomeBanner && !search && (
                  <WiseSearchWelcomeBanner onDismiss={handleDismissWelcome} />
                )}

                {/* Loading state for search */}
                {isSearching && (
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      padding: 3,
                    }}
                  >
                    <CircularProgress size={20} sx={{ color: "brand.primary" }} />
                    <Typography sx={{ ml: 2, color: vwPalette.text.tertiary }}>
                      Searching...
                    </Typography>
                  </Box>
                )}

                {/* Empty state */}
                {!isSearching && isSearchMode && flatResults.length === 0 && (
                  <Command.Empty className="command-empty">
                    <Box
                      sx={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 1,
                      }}
                    >
                      <Search size={24} color={vwPalette.text.accent} />
                      <Typography
                        sx={{
                          color: "text.secondary",
                        }}
                      >
                        {search
                          ? `No results found for "${search}"${reviewStatus ? ` with status "${REVIEW_STATUS_OPTIONS.find((o) => o.value === reviewStatus)?.label}"` : ""}`
                          : `No files found with status "${REVIEW_STATUS_OPTIONS.find((o) => o.value === reviewStatus)?.label}"`}
                      </Typography>
                      <Typography
                        variant="caption"
                        sx={{
                          color: "text.secondary",
                        }}
                      >
                        {search
                          ? "Try different keywords or check spelling"
                          : "Try a different status or add a search term"}
                      </Typography>
                    </Box>
                  </Command.Empty>
                )}

                {/* Search Results */}
                {isSearchMode && !isSearching && flatResults.length > 0 && (
                  <>
                    <Box
                      sx={{
                        px: 2,
                        py: 1,
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <Typography
                        variant="caption"
                        sx={{ color: vwPalette.text.accent, fontWeight: 400 }}
                      >
                        {actualTotalCount} result{actualTotalCount !== 1 ? "s" : ""} found
                        {reviewStatus && (
                          <Typography
                            component="span"
                            variant="caption"
                            sx={{ color: "brand.primary", fontWeight: 500, ml: 0.5 }}
                          >
                            &middot; Filtered by:{" "}
                            {REVIEW_STATUS_OPTIONS.find((o) => o.value === reviewStatus)?.label}
                          </Typography>
                        )}
                      </Typography>
                    </Box>

                    {groupedSearchResults.map(({ entityType, displayName, results }) => (
                      <Command.Group
                        key={entityType}
                        heading={displayName}
                        className="command-group"
                      >
                        {results.map((result) => {
                          const IconComponent = ENTITY_ICONS[entityType] || FileText;
                          return (
                            <Command.Item
                              key={`${entityType}-${result.id}`}
                              value={`${entityType}-${result.id}-${result.title} ${result.subtitle || ""}`}
                              onSelect={() => handleSearchResultSelect(result)}
                              className="command-item"
                              role="option"
                            >
                              <Box
                                sx={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 1.5,
                                  width: "100%",
                                }}
                              >
                                <Box
                                  sx={{
                                    color: vwPalette.text.accent,
                                    opacity: 0.8,
                                    display: "flex",
                                    alignItems: "center",
                                    marginRight: "4px",
                                  }}
                                  aria-hidden="true"
                                >
                                  <IconComponent size={16} />
                                </Box>
                                <Box sx={{ flex: 1, overflow: "hidden" }}>
                                  <Typography variant="body2" className="command-item-title" noWrap>
                                    {result.title}
                                  </Typography>
                                </Box>
                                <Box
                                  className="command-item-chevron"
                                  sx={{
                                    color: vwPalette.text.accent,
                                    display: "flex",
                                    alignItems: "center",
                                    opacity: 0,
                                    transition: "opacity 0.15s ease-in-out",
                                  }}
                                  aria-hidden="true"
                                >
                                  <ChevronRight size={14} />
                                </Box>
                              </Box>
                            </Command.Item>
                          );
                        })}
                      </Command.Group>
                    ))}
                  </>
                )}

                {/* Commands (show when not in search mode) */}
                {!isSearchMode && (
                  <>
                    {/* Recent Searches */}
                    {recentSearches.length > 0 && !search && (
                      <Command.Group heading="Recent searches" className="command-group">
                        {recentSearches.map((recent) => (
                          <Command.Item
                            key={recent.timestamp}
                            value={`recent ${recent.query}`}
                            onSelect={() => handleRecentSearchClick(recent.query)}
                            className="command-item"
                          >
                            <Box
                              sx={{
                                display: "flex",
                                alignItems: "center",
                                gap: 1.5,
                                width: "100%",
                              }}
                            >
                              <Clock
                                size={16}
                                color={vwPalette.text.accent}
                                opacity={0.8}
                                style={{ marginRight: "4px" }}
                              />
                              <Typography variant="body2" sx={{ flex: 1 }}>
                                {recent.query}
                              </Typography>
                              <Box
                                component="button"
                                onClick={(e: React.MouseEvent) =>
                                  handleRemoveRecentSearch(e, recent.timestamp)
                                }
                                sx={{
                                  "background": "none",
                                  "border": "none",
                                  "padding": "4px",
                                  "cursor": "pointer",
                                  "display": "flex",
                                  "alignItems": "center",
                                  "justifyContent": "center",
                                  "borderRadius": radiusPx.sm,
                                  "color": vwPalette.text.accent,
                                  "&:hover": {
                                    background: "rgba(0, 0, 0, 0.05)",
                                    color: vwPalette.text.tertiary,
                                  },
                                }}
                                aria-label={`Remove "${recent.query}" from recent searches`}
                              >
                                <X size={14} />
                              </Box>
                            </Box>
                          </Command.Item>
                        ))}
                      </Command.Group>
                    )}

                    <Command.Empty className="command-empty">
                      <Typography
                        sx={{
                          color: "text.secondary",
                        }}
                      >
                        No commands found for "{search}"
                      </Typography>
                    </Command.Empty>

                    {groupedCommands.map(
                      ({
                        group,
                        commands: groupCommands,
                      }: {
                        group: { id: string; label: string; priority: number };
                        commands: CommandType[];
                      }) => (
                        <Command.Group
                          key={group.id}
                          heading={group.label}
                          className="command-group"
                        >
                          {groupCommands.map((command) => (
                            <Command.Item
                              key={command.id}
                              value={`${command.label} ${command.description} ${command.keywords?.join(" ")}`}
                              onSelect={() => handleCommandSelect(command)}
                              className="command-item"
                              role="option"
                              aria-describedby={
                                command.description ? `desc-${command.id}` : undefined
                              }
                            >
                              <Box
                                sx={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 2,
                                  width: "100%",
                                }}
                              >
                                {command.icon && (
                                  <Box
                                    sx={{
                                      color: vwPalette.text.accent,
                                      opacity: 0.8,
                                      display: "flex",
                                      alignItems: "center",
                                    }}
                                    aria-hidden="true"
                                  >
                                    <command.icon size={16} strokeWidth={1.5} />
                                  </Box>
                                )}
                                <Typography
                                  variant="body2"
                                  className="command-item-title"
                                  sx={{ flex: 0, whiteSpace: "nowrap" }}
                                >
                                  {command.label}
                                </Typography>
                                {command.description && (
                                  <Typography
                                    id={`desc-${command.id}`}
                                    variant="caption"
                                    sx={{
                                      marginLeft: "auto",
                                      color: vwPalette.text.accent,
                                      opacity: 0.8,
                                    }}
                                    aria-label={`Description: ${command.description}`}
                                  >
                                    {command.description}
                                  </Typography>
                                )}
                                {command.shortcut && (
                                  <Box
                                    sx={{ display: "flex", gap: 0.5 }}
                                    aria-label={`Keyboard shortcut: ${command.shortcut.join(" ")}`}
                                  >
                                    {command.shortcut.map((key: string, index: number) => (
                                      <Typography
                                        key={index}
                                        variant="caption"
                                        sx={{
                                          backgroundColor: "rgba(0, 0, 0, 0.1)",
                                          padding: "2px 6px",
                                          borderRadius: radiusPx.sm,
                                          fontSize: "11px",
                                        }}
                                        aria-hidden="true"
                                      >
                                        {key}
                                      </Typography>
                                    ))}
                                  </Box>
                                )}
                                <Box
                                  className="command-item-chevron"
                                  sx={{
                                    color: vwPalette.text.accent,
                                    display: "flex",
                                    alignItems: "center",
                                    opacity: 0,
                                    transition: "opacity 0.15s ease-in-out",
                                    marginLeft:
                                      command.shortcut || command.description ? "8px" : "auto",
                                  }}
                                  aria-hidden="true"
                                >
                                  <ChevronRight size={14} />
                                </Box>
                              </Box>
                            </Command.Item>
                          ))}
                        </Command.Group>
                      ),
                    )}
                  </>
                )}
              </Command.List>

              {/* Navigation hints footer */}
              <Box
                className="command-footer"
                sx={{
                  padding: "4px 16px",
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  fontSize: "10px",
                  minHeight: "24px",
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                  <Box
                    className="command-footer-key"
                    sx={{ display: "flex", alignItems: "center", gap: "2px" }}
                  >
                    <ArrowUp size={10} />
                    <ArrowDown size={10} />
                  </Box>
                  <Typography sx={{ fontSize: "10px", color: vwPalette.text.tertiary }}>
                    Navigate
                  </Typography>
                </Box>

                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                  <Box
                    className="command-footer-key"
                    sx={{ display: "flex", alignItems: "center" }}
                  >
                    <CornerDownLeft size={10} />
                  </Box>
                  <Typography sx={{ fontSize: "10px", color: vwPalette.text.tertiary }}>
                    Select
                  </Typography>
                </Box>

                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                  <Box
                    className="command-footer-key"
                    sx={{ display: "flex", alignItems: "center" }}
                    aria-hidden="true"
                  >
                    <X size={10} />
                  </Box>
                  <Typography sx={{ fontSize: "10px", color: vwPalette.text.tertiary }}>
                    or
                  </Typography>
                  <Box className="command-footer-key">esc</Box>
                  <Typography sx={{ fontSize: "10px", color: vwPalette.text.tertiary }}>
                    to close
                  </Typography>
                </Box>

                <Box sx={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 0.5 }}>
                  <Typography sx={{ fontSize: "10px", color: vwPalette.text.tertiary }}>
                    You can use
                  </Typography>
                  <Box className="command-footer-key">{isMac ? "⌘" : "Ctrl"}</Box>
                  <Box className="command-footer-key">K</Box>
                  <Typography sx={{ fontSize: "10px", color: vwPalette.text.tertiary }}>
                    to easily open Wise Search
                  </Typography>
                </Box>
              </Box>
            </div>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
