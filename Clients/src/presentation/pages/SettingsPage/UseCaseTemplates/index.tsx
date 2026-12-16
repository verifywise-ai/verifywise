import { useMemo, useState } from "react";
import {
  Box,
  CircularProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
  useTheme,
} from "@mui/material";
import { ListChecks, Pencil, Plus, Trash2 } from "lucide-react";
import { CustomizableButton } from "../../../components/button/customizable-button";
import SearchBox from "../../../components/Search/SearchBox";
import ConfirmationModal from "../../../components/Dialogs/ConfirmationModal";
import singleTheme from "../../../themes/v1SingleTheme";
import {
  useDeleteOrgUseCaseTemplate,
  useOrgUseCaseTemplates,
} from "../../../../application/hooks/useOrgUseCaseTemplates";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import type { OrgUseCaseTemplate } from "../../../../domain/types/OrgUseCaseTemplate";
import { fill, pluralKey } from "../../../../i18n/fill";
import { radiusPx } from "../../../themes/palette";
import TemplateEditor from "./TemplateEditor";
import ApplyMissingModal from "./ApplyMissingModal";

const cellStyle = singleTheme.tableStyles.primary.body.cell;
const headerCellStyle = singleTheme.tableStyles.primary.header.cell;

/** The editor is closed (null), open on a new template ("new"), or on one template. */
type EditorState = null | "new" | OrgUseCaseTemplate;

export default function UseCaseTemplates() {
  const theme = useTheme();
  const { t, lang } = useTranslation();
  const { data: templates, isLoading, isError, refetch } = useOrgUseCaseTemplates();
  const deleteTemplate = useDeleteOrgUseCaseTemplate();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<EditorState>(null);
  const [deleting, setDeleting] = useState<OrgUseCaseTemplate | null>(null);
  const [reviewing, setReviewing] = useState<OrgUseCaseTemplate | null>(null);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = templates ?? [];
    return query ? list.filter((item) => item.name.toLowerCase().includes(query)) : list;
  }, [templates, search]);

  const handleDelete = async () => {
    if (!deleting || deleteTemplate.isPending) return;
    try {
      await deleteTemplate.mutateAsync(deleting.id);
      setDeleting(null);
    } catch {
      // The request interceptor shows the error; keep the dialog open.
    }
  };

  const newTemplateButton = (
    <CustomizableButton
      variant="contained"
      text={t("New template")}
      icon={<Plus size={16} />}
      onClick={() => setEditing("new")}
      testId="use-case-template-new"
    />
  );

  const renderBody = () => {
    if (isLoading) {
      return (
        <Stack sx={{ alignItems: "center", py: "32px" }}>
          <CircularProgress size={20} />
        </Stack>
      );
    }
    if (isError) {
      return (
        <Stack sx={{ alignItems: "flex-start", gap: "8px" }}>
          <Typography sx={{ fontSize: 13, color: theme.palette.error.main }}>
            {t("The templates could not be loaded.")}
          </Typography>
          <CustomizableButton
            variant="outlined"
            text={t("Try again")}
            onClick={() => refetch()}
            testId="use-case-templates-retry"
          />
        </Stack>
      );
    }
    if ((templates ?? []).length === 0) {
      return (
        <Stack
          sx={{
            alignItems: "center",
            gap: "12px",
            p: "32px",
            border: `1px dashed ${theme.palette.border.light}`,
            borderRadius: radiusPx.sm,
          }}
        >
          <Typography sx={{ fontSize: 13, color: theme.palette.text.secondary }}>
            {t("Templates prefill a new use case with your frameworks and risks.")}
          </Typography>
          {newTemplateButton}
        </Stack>
      );
    }
    return (
      <Stack sx={{ gap: "12px" }}>
        <Box sx={{ maxWidth: "320px" }}>
          <SearchBox placeholder={t("Search templates")} value={search} onChange={setSearch} />
        </Box>
        {visible.length === 0 ? (
          <Typography sx={{ fontSize: 13, color: theme.palette.text.secondary }}>
            {t("No templates match your search.")}
          </Typography>
        ) : (
          <TableContainer sx={singleTheme.tableStyles.primary.frame}>
            <Table>
              <TableHead>
                <TableRow sx={singleTheme.tableStyles.primary.header.row}>
                  <TableCell sx={headerCellStyle}>{t("Name")}</TableCell>
                  <TableCell sx={headerCellStyle}>{t("Frameworks")}</TableCell>
                  <TableCell sx={headerCellStyle}>{t("Risks")}</TableCell>
                  <TableCell sx={headerCellStyle}>{t("Used by")}</TableCell>
                  <TableCell sx={headerCellStyle} />
                </TableRow>
              </TableHead>
              <TableBody>
                {visible.map((item) => (
                  <TableRow
                    key={item.id}
                    sx={singleTheme.tableStyles.primary.body.row}
                    data-testid={`use-case-template-row-${item.id}`}
                  >
                    <TableCell sx={cellStyle}>
                      <Typography
                        sx={{ fontSize: 13, fontWeight: 500 }}
                        data-vw-no-translate="true"
                      >
                        {item.name}
                      </Typography>
                    </TableCell>
                    <TableCell
                      sx={cellStyle}
                      data-testid={`use-case-template-frameworks-${item.id}`}
                    >
                      {item.frameworks.length}
                    </TableCell>
                    <TableCell sx={cellStyle} data-testid={`use-case-template-risks-${item.id}`}>
                      {item.risks.length}
                    </TableCell>
                    <TableCell sx={cellStyle} data-testid={`use-case-template-used-by-${item.id}`}>
                      {fill(
                        t(pluralKey(lang, item.used_by_count, "{n} use case", "{n} use cases")),
                        { n: item.used_by_count },
                      )}
                    </TableCell>
                    <TableCell sx={cellStyle} align="right">
                      <Stack direction="row" sx={{ gap: "4px", justifyContent: "flex-end" }}>
                        {item.used_by_count > 0 && (
                          <CustomizableButton
                            iconOnly
                            variant="text"
                            color="secondary"
                            ariaLabel={fill(t("Review missing items: {name}"), {
                              name: item.name,
                            })}
                            title={t("Review missing items")}
                            onClick={() => setReviewing(item)}
                            testId={`use-case-template-review-${item.id}`}
                          >
                            <ListChecks size={16} />
                          </CustomizableButton>
                        )}
                        <CustomizableButton
                          iconOnly
                          variant="text"
                          color="secondary"
                          ariaLabel={fill(t("Edit template: {name}"), { name: item.name })}
                          title={t("Edit template")}
                          onClick={() => setEditing(item)}
                          testId={`use-case-template-edit-${item.id}`}
                        >
                          <Pencil size={16} />
                        </CustomizableButton>
                        <CustomizableButton
                          iconOnly
                          variant="text"
                          color="secondary"
                          ariaLabel={fill(t("Delete template: {name}"), { name: item.name })}
                          title={t("Delete template")}
                          onClick={() => setDeleting(item)}
                          testId={`use-case-template-delete-${item.id}`}
                        >
                          <Trash2 size={16} />
                        </CustomizableButton>
                      </Stack>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Stack>
    );
  };

  const hasTemplates = (templates ?? []).length > 0;

  return (
    <Stack sx={{ gap: "16px" }}>
      <Stack
        direction="row"
        sx={{ justifyContent: "space-between", alignItems: "flex-start", gap: "16px" }}
      >
        <Box>
          <Typography sx={{ fontSize: 15, fontWeight: 600 }}>{t("Use case templates")}</Typography>
          <Typography sx={{ fontSize: 13, color: theme.palette.text.secondary, mt: "4px" }}>
            {t(
              "Your organization's starting points for new use cases. Changes reach existing use cases only when you add missing items to them.",
            )}
          </Typography>
        </Box>
        {hasTemplates && newTemplateButton}
      </Stack>

      {renderBody()}

      {editing !== null && (
        <TemplateEditor
          template={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {reviewing && <ApplyMissingModal template={reviewing} onClose={() => setReviewing(null)} />}
      {deleting && (
        <ConfirmationModal
          title={fill(t("Delete template: {name}"), { name: deleting.name })}
          body={
            <Typography sx={{ fontSize: 13 }}>
              {deleting.used_by_count === 0
                ? t("No use case uses this template.")
                : fill(
                    t(
                      pluralKey(
                        lang,
                        deleting.used_by_count,
                        "{n} use case uses this template. It keeps its frameworks and risks and loses only the link.",
                        "{n} use cases use this template. They keep their frameworks and risks and lose only the link.",
                      ),
                    ),
                    { n: deleting.used_by_count },
                  )}
            </Typography>
          }
          cancelText={t("Cancel")}
          proceedText={t("Delete")}
          onCancel={() => setDeleting(null)}
          onProceed={handleDelete}
          isLoading={deleteTemplate.isPending}
          proceedButtonColor="error"
          proceedButtonVariant="contained"
          TitleFontSize={0}
        />
      )}
    </Stack>
  );
}
