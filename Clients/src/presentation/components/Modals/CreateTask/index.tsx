/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { FC, useState, useCallback, useEffect, useRef, useMemo } from "react";
import { useTheme, Stack, Typography, Box } from "@mui/material";
import Field from "../../Inputs/Field";
import DatePicker from "../../Inputs/Datepicker";
import SelectComponent from "../../Inputs/Select";
import ChipInput from "../../Inputs/ChipInput";
import EntityLinkSelector, { EntityLink } from "../../EntityLinkSelector";
import { ChevronDown as GreyDownArrowIcon, Flag } from "lucide-react";
import StandardModal from "../StandardModal";
import TabBar from "../../TabBar";
import { TabContext } from "@mui/lab";
import { HistorySidebar } from "../../Common/HistorySidebar";
import CustomFieldsSection, { type CustomFieldsSectionHandle } from "../../CustomFieldsSection";
import { useRequiredCustomFieldsGate } from "../../CustomFieldsSection/RequiredCustomFieldsGate";
import { ICreateTaskFormValues, ICreateTaskProps } from "../../../types/interfaces/i.task";
import { useFormValidation } from "../../../../application/hooks/useFormValidation";
import dayjs, { Dayjs } from "dayjs";
import { datePickerStyle } from "../../Forms/ProjectForm/style";
import useUsers from "../../../../application/hooks/useUsers";
import { useAuth } from "../../../../application/hooks/useAuth";
import { useCan } from "../../../../application/hooks/useCan";
import { useModalKeyHandling } from "../../../../application/hooks/useModalKeyHandling";
import { checkStringValidation } from "../../../../application/validations/stringValidation";
import { TaskPriority, TaskStatus } from "../../../../domain/enums/task.enum";
import AutoCompleteField from "../../Inputs/Autocomplete";
import { CustomSelect } from "../../CustomSelect";
import { getChangedTaskValues } from "./getChangedTaskValues";
import {
  PRIORITY_COLOR_MAP,
  PRIORITY_DISPLAY_MAP,
  TASK_PRIORITY_OPTIONS,
} from "../../../constants/priorityOptions";

const initialState: ICreateTaskFormValues = {
  title: "",
  description: "",
  priority: TaskPriority.MEDIUM,
  status: TaskStatus.OPEN,
  due_date: "",
  assignees: [],
  categories: [],
  entity_links: [],
};

const statusOptions = [
  { _id: TaskStatus.OPEN, name: "Open" },
  { _id: TaskStatus.IN_PROGRESS, name: "In progress" },
  { _id: TaskStatus.COMPLETED, name: "Completed" },
];

const CreateTask: FC<ICreateTaskProps> = ({
  isOpen,
  setIsOpen,
  onSuccess,
  initialData,
  mode = "create",
}) => {
  const theme = useTheme();
  const { users } = useUsers();
  const { userId, userRoleName } = useAuth();
  const hasTaskEdit = useCan("task.edit");
  // The rules of PUT /tasks/:id (updateTaskByIdQuery): due date and priority
  // belong to the creator and admins, assignees also to task.edit holders. The
  // server's admin rule is the role itself, so no permission key covers it.
  const isOwnerOrAdmin =
    mode !== "edit" ||
    userRoleName === "Admin" ||
    userRoleName === "SuperAdmin" ||
    (userId != null && Number(initialData?.creator_id) === Number(userId));
  const canEditSchedule = isOwnerOrAdmin;
  const canEditAssignees = isOwnerOrAdmin || hasTaskEdit;
  const [values, setValues] = useState<ICreateTaskFormValues>(initialState);
  const validators = useMemo(
    () => ({
      title: (v: unknown) => {
        const r = checkStringValidation("Task title", v as string, 1, 64);
        return r.accepted ? "" : r.message;
      },
      description: (v: unknown) => {
        const r = checkStringValidation("Description", v as string, 0, 256);
        return r.accepted ? "" : r.message;
      },
      priority: (v: unknown) => (!v ? "Priority is required." : ""),
      status: (v: unknown) => (!v ? "Status is required." : ""),
      // A field the user cannot change must not block saving the others.
      due_date: (v: unknown) => (canEditSchedule && !v ? "Due date is required." : ""),
      assignees: (v: unknown) => {
        if (!canEditAssignees) return "";
        const assignees = v as ICreateTaskFormValues["assignees"];
        if (!assignees || assignees.length === 0) {
          return "At least one assignee is required.";
        }
        const ids = assignees.map((a) => String(a.id));
        if (new Set(ids).size !== ids.length) {
          return "Assignees cannot contain duplicates.";
        }
        return "";
      },
    }),
    [canEditSchedule, canEditAssignees],
  );
  const { errors, validateAll, validateField, clearFieldError, resetErrors } =
    useFormValidation<ICreateTaskFormValues>(validators);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState("details");
  const customFieldsRef = useRef<CustomFieldsSectionHandle | null>(null);
  const customFieldsGate = useRequiredCustomFieldsGate("task", initialData?.id ?? null);
  // Tracks the last hydrated (initialData, users-ready) pair so refetches
  // that return a new `users` array identity (e.g. react-query
  // refetchOnWindowFocus) do NOT reset the form while the user is editing —
  // the old behavior silently wiped freshly added linked items.
  const hydratedRef = useRef<{ data: unknown; usersReady: boolean } | null>(null);
  // The values as loaded from the task, to save only what the user changed.
  const loadedValuesRef = useRef<ICreateTaskFormValues>(initialState);

  useEffect(() => {
    if (!isOpen) {
      hydratedRef.current = null;
      setValues(initialState);
      resetErrors();
      setIsSubmitting(false);
      setActiveTab("details");
      return;
    }

    // useEffect: hydrating when users transitions unloaded -> loaded is still
    // allowed (assignee names need the users list); any later identity or
    // emptiness fluctuation must NOT reset in-progress edits.
    const usersReady = Array.isArray(users) && users.length > 0;
    const prev = hydratedRef.current;
    if (prev && prev.data === initialData) {
      if (prev.usersReady) return; // hydrated for this task; never reset again
      if (!usersReady) return; // users still unavailable; keep current values
      // users just became ready -> fall through and hydrate once
    }
    hydratedRef.current = { data: initialData, usersReady };
    console.debug(
      "[TaskLinkDebug] hydrate task=",
      initialData?.id ?? "new",
      "links=",
      initialData?.entity_links?.length ?? 0,
      "usersReady=",
      usersReady,
    );

    if (initialData) {
      const loadedValues: ICreateTaskFormValues = {
        title: initialData.title || "",
        description: initialData.description || "",
        priority: initialData.priority || TaskPriority.MEDIUM,
        status: initialData.status || TaskStatus.OPEN,
        due_date: initialData.due_date ? dayjs(initialData.due_date).format("YYYY-MM-DD") : "",
        assignees: (() => {
          if (!initialData.assignees || !users) return [];

          // Handle both possible data structures
          return initialData.assignees
            .map((assignee) => {
              // If assignee is a string/number (user ID)
              if (typeof assignee === "string" || typeof assignee === "number") {
                const user = users.find((u) => u.id === Number(assignee));
                return user
                  ? {
                      id: user.id,
                      name: user.name,
                      surname: user.surname || "",
                      email: user.email,
                    }
                  : null;
              }
              // If assignee is an ITaskAssignee object
              else if (assignee && typeof assignee === "object" && "user_id" in assignee) {
                const user = users.find((u) => u.id === Number(assignee.user_id));
                return user
                  ? {
                      id: user.id,
                      name: user.name,
                      surname: user.surname || "",
                      email: user.email,
                    }
                  : null;
              }
              return null;
            })
            .filter(
              (
                user,
              ): user is {
                id: number;
                name: string;
                surname: string;
                email: string;
              } => user !== null,
            );
        })(),
        categories: initialData.categories || [],
        entity_links: initialData.entity_links || [],
      };
      loadedValuesRef.current = loadedValues;
      setValues(loadedValues);
    } else {
      setValues(initialState);
    }
  }, [isOpen, mode, initialData, users, resetErrors]);

  const handleOnTextFieldChange = useCallback(
    (prop: keyof ICreateTaskFormValues) => (event: React.ChangeEvent<HTMLInputElement>) => {
      const value = event.target.value;
      setValues((prev) => ({ ...prev, [prop]: value }));
      clearFieldError(prop);
    },
    [clearFieldError],
  );

  const handleOnSelectChange = useCallback(
    (prop: keyof ICreateTaskFormValues) => (event: any) => {
      const value = event.target.value;
      setValues((prev) => ({ ...prev, [prop]: value }));
      clearFieldError(prop);
    },
    [clearFieldError],
  );

  const handlePrioritySelect = useCallback(
    async (newValue: string) => {
      setValues((prev) => ({ ...prev, priority: newValue as TaskPriority }));
      clearFieldError("priority");
      return true;
    },
    [clearFieldError],
  );

  const handleAssigneesChange = useCallback(
    (_event: React.SyntheticEvent, newValue: any[]) => {
      // Use stable duplicate check with string-based IDs
      const assigneeIds = newValue.map((a) => String(a.id));
      const uniqueAssigneeIds = [...new Set(assigneeIds)];

      // If duplicates were found, remove them automatically
      const uniqueAssignees = uniqueAssigneeIds
        .map((id) => newValue.find((assignee) => String(assignee.id) === id))
        .filter(Boolean);

      setValues((prev) => ({ ...prev, assignees: uniqueAssignees }));
      if (uniqueAssignees.length === 0) {
        validateField("assignees", uniqueAssignees, { ...values, assignees: uniqueAssignees });
      } else {
        clearFieldError("assignees");
      }
    },
    [clearFieldError, validateField, values],
  );

  const handleDateChange = useCallback(
    (newDate: Dayjs | null) => {
      if (newDate?.isValid()) {
        setValues((prev) => ({
          ...prev,
          due_date: newDate ? newDate.toISOString().split("T")[0] : "",
        }));
        clearFieldError("due_date");
      }
    },
    [clearFieldError],
  );

  const handleEntityLinksChange = useCallback((newLinks: EntityLink[]) => {
    console.debug("[TaskLinkDebug] entity_links onChange:", JSON.stringify(newLinks));
    setValues((prev) => ({
      ...prev,
      entity_links: newLinks,
    }));
  }, []);

  const handleClose = () => {
    setIsOpen(false);
    setActiveTab("details");
  };

  const handleSaveTask = async (event?: React.FormEvent) => {
    if (event) event.preventDefault();
    if (customFieldsGate.blocked) return;

    if (validateAll(values)) {
      setIsSubmitting(true);
      try {
        let cfFlushFailed = false;
        if (onSuccess) {
          const { assignees, ...otherValues } =
            mode === "edit" ? getChangedTaskValues(values, loadedValuesRef.current) : values;
          // Convert assignees back to string array for API
          const formattedValues = {
            ...otherValues,
            ...(assignees && { assignees: assignees.map((user) => String(user.id)) }),
          };
          console.debug(
            "[TaskLinkDebug] submit entity_links:",
            JSON.stringify(formattedValues.entity_links),
          );
          const result = await onSuccess(formattedValues as any);
          // Parent's onSuccess returns the new entity id on create. In edit
          // mode the id is already known.
          const newId =
            result && typeof result === "object" && "id" in result
              ? (result as { id?: number }).id
              : undefined;
          const targetId = mode === "edit" ? initialData?.id : newId;
          if (targetId && customFieldsRef.current?.hasPendingValues()) {
            try {
              await customFieldsRef.current.flush(targetId);
            } catch (cfError) {
              cfFlushFailed = true;
              console.error("Task saved, but custom field values failed to save:", cfError);
            }
          }
        }
        if (cfFlushFailed) {
          // Task is saved. Keep modal open so the inline warning from
          // CustomFieldsSection stays visible.
          return;
        }
        handleClose();
      } catch (error) {
        console.error("Error submitting task:", error);
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  // Add modal key handling
  useModalKeyHandling({
    isOpen,
    onClose: handleClose,
  });

  // Memoize options computation to avoid remapping on every render
  const assigneeOptions = useMemo(() => {
    return (users ?? [])
      .map((user) => ({
        id: user.id,
        name: user.name,
        surname: user.surname ?? "",
        email: user.email,
      }))
      .filter((u) => !values.assignees?.some((a) => a.id === u.id));
  }, [users, values.assignees]);

  // Create consistent field style
  const fieldStyle = useMemo(
    () => ({
      "backgroundColor": theme.palette.background.main,
      "& input": {
        padding: "0 14px",
      },
    }),
    [theme.palette.background.main],
  );

  const isEditMode = mode === "edit";
  const taskEntityId = initialData?.id;

  const formContent = (
    <Stack spacing={6}>
      {!canEditSchedule && (
        <Typography variant="caption" color={theme.palette.text.tertiary}>
          The task creator or an admin can change the locked fields.
        </Typography>
      )}
      {/* Row 1: Task title | Assignees */}
      <Stack direction="row" spacing={6} sx={{ width: "748px" }}>
        <Field
          id="title"
          label="Task title"
          width="350px"
          value={values.title}
          onChange={handleOnTextFieldChange("title")}
          error={errors.title}
          isRequired
          sx={fieldStyle}
          placeholder="Enter task title"
        />

        <AutoCompleteField
          multiple
          id="assignees-input"
          label="Assignees"
          isRequired={canEditAssignees}
          disabled={!canEditAssignees}
          placeholder="Select assignees"
          error={errors.assignees}
          value={values.assignees}
          options={assigneeOptions}
          onChange={handleAssigneesChange}
          getOptionLabel={(user) => `${user.name} ${user.surname}`.trim()}
          renderOption={(props, option) => {
            const { key, ...optionProps } = props;
            const userEmail =
              option.email.length > 30 ? `${option.email.slice(0, 30)}...` : option.email;
            return (
              <Box component="li" key={key} {...optionProps}>
                <Typography sx={{ fontSize: "13px" }}>
                  {option.name} {option.surname}
                </Typography>
                <Typography
                  sx={{
                    fontSize: "11px",
                    color: "rgb(157, 157, 157)",
                    position: "absolute",
                    right: "9px",
                  }}
                >
                  {userEmail}
                </Typography>
              </Box>
            );
          }}
          noOptionsText={
            values.assignees.length === (users?.length ?? 0) ? "All members selected" : "No options"
          }
          popupIcon={<GreyDownArrowIcon size={16} />}
          sx={{ width: "350px" }}
        />
      </Stack>

      {/* Row 2: Status | Categories */}
      <Stack direction="row" spacing={6} sx={{ width: "748px" }}>
        <SelectComponent
          items={statusOptions}
          value={values.status}
          error={errors.status}
          sx={{
            width: "350px",
            backgroundColor: theme.palette.background.main,
          }}
          id="status"
          label="Status"
          isRequired
          onChange={handleOnSelectChange("status")}
          placeholder="Select status"
        />

        <ChipInput
          id="categories-input"
          label="Categories"
          value={values.categories}
          onChange={(newValue) => {
            setValues((prevValues) => ({
              ...prevValues,
              categories: newValue,
            }));
            clearFieldError("categories");
          }}
          placeholder="Enter categories"
          error={errors.categories}
          sx={{ width: "350px" }}
        />
      </Stack>

      {/* Row 3: Priority | Due date */}
      <Stack direction="row" spacing={6} sx={{ width: "748px" }}>
        <Stack gap={theme.spacing(2)} sx={{ width: "350px" }}>
          <Typography
            component="p"
            variant="body1"
            color={theme.palette.text.secondary}
            fontWeight={500}
            fontSize={"13px"}
            sx={{ margin: 0, height: "22px" }}
          >
            {canEditSchedule ? "Priority *" : "Priority"}
          </Typography>
          <CustomSelect
            currentValue={values.priority}
            onValueChange={handlePrioritySelect}
            options={TASK_PRIORITY_OPTIONS.map((priority) => {
              const displayPriority = PRIORITY_DISPLAY_MAP[priority as TaskPriority] || priority;
              return {
                value: priority,
                label: displayPriority,
                icon: Flag,
                color: PRIORITY_COLOR_MAP[priority as TaskPriority],
              };
            })}
            disabled={!canEditSchedule || isSubmitting}
            size="medium"
            sx={{
              width: "350px",
              backgroundColor: theme.palette.background.main,
            }}
          />
          {errors.priority && (
            <Typography
              color="error"
              variant="caption"
              sx={{
                mt: theme.spacing(0.5),
                ml: theme.spacing(0.5),
                color: theme.palette.error.main,
                fontSize: theme.typography.caption.fontSize,
              }}
            >
              {errors.priority}
            </Typography>
          )}
        </Stack>

        <DatePicker
          label="Due date"
          date={values.due_date ? dayjs(values.due_date) : null}
          handleDateChange={handleDateChange}
          sx={{
            ...datePickerStyle,
            width: "350px",
            backgroundColor: theme.palette.background.main,
          }}
          isRequired={canEditSchedule}
          disabled={!canEditSchedule}
          error={errors.due_date}
        />
      </Stack>

      {/* Row 4: Description (full width) */}
      <Stack direction="row" spacing={6} sx={{ width: "748px" }}>
        <Field
          id="description"
          label="Description"
          width="100%"
          type="description"
          value={values.description}
          onChange={handleOnTextFieldChange("description")}
          error={errors.description}
          sx={fieldStyle}
          placeholder="Enter description"
        />
      </Stack>

      {/* Row 5: Entity Links */}
      <Stack direction="row" spacing={6} sx={{ width: "748px" }}>
        <Box sx={{ width: "100%" }}>
          <EntityLinkSelector
            value={values.entity_links}
            onChange={handleEntityLinksChange}
            disabled={isSubmitting}
          />
        </Box>
      </Stack>
    </Stack>
  );

  return (
    <StandardModal
      isOpen={isOpen}
      onClose={handleClose}
      title={isEditMode ? "Edit task" : "Create new task"}
      description={
        isEditMode
          ? "Update task details and assign team members."
          : "Create a new task by filling in the following details."
      }
      onSubmit={activeTab === "details" ? handleSaveTask : undefined}
      submitButtonText={isEditMode ? "Update task" : "Create task"}
      isSubmitting={isSubmitting || customFieldsGate.blocked}
      maxWidth="800px"
    >
      <TabContext value={activeTab}>
        <Box sx={{ marginBottom: 3 }}>
          <TabBar
            tabs={
              isEditMode && taskEntityId
                ? [
                    { label: "Task details", value: "details", icon: "CheckSquare" },
                    { label: "Custom fields", value: "custom-fields", icon: "Settings" },
                    { label: "Activity", value: "activity", icon: "History" },
                  ]
                : [
                    { label: "Task details", value: "details", icon: "CheckSquare" },
                    { label: "Custom fields", value: "custom-fields", icon: "Settings" },
                  ]
            }
            activeTab={activeTab}
            onChange={(_, newValue) => setActiveTab(newValue)}
          />
        </Box>
        <Box sx={{ display: activeTab === "details" ? "block" : "none" }}>{formContent}</Box>
        <Box sx={{ display: activeTab === "custom-fields" ? "block" : "none" }}>
          <CustomFieldsSection
            ref={customFieldsRef}
            entityType="task"
            entityId={taskEntityId ?? null}
            onPendingChange={customFieldsGate.onPendingChange}
          />
        </Box>
        {activeTab === "activity" && isEditMode && taskEntityId && (
          <HistorySidebar inline isOpen={true} entityType="task" entityId={taskEntityId} />
        )}
      </TabContext>
    </StandardModal>
  );
};

export default CreateTask;
