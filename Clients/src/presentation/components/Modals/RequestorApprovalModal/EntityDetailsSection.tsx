/**
 * Entity Details Section Component
 *
 * Renders entity-specific details based on the entity type configuration.
 * This component is designed to be extensible for future entity types.
 */

import React from "react";
import { Stack, Typography } from "@mui/material";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import DetailField from "./DetailField";
import {
  getEntityTypeConfig,
  isEntityDeleted,
  EntityTypeConfig,
  DetailFieldConfig,
} from "./entityTypeConfig";
import { background, status, palette as vwPalette, radiusPx } from "../../../themes/palette";

interface EntityDetailsSectionProps {
  details: Record<string, any>;
}

const EntityDetailsSection: React.FC<EntityDetailsSectionProps> = ({ details }) => {
  const formatDate = useFormattedDate();
  const entityType = details?.entityType;
  const config: EntityTypeConfig = getEntityTypeConfig(entityType);

  // Container styles
  const containerStyles = {
    backgroundColor: `${background.accent}`,
    border: `1px solid ${status.default.border}`,
    borderRadius: radiusPx.lg,
    padding: "16px",
  };

  // Deleted entity message styles
  const deletedMessageStyles = {
    backgroundColor: vwPalette.accent.red.bg,
    padding: "12px",
    borderRadius: radiusPx.md,
    border: `1px solid ${vwPalette.status.error.border}`,
  };

  const renderFieldValue = (field: DetailFieldConfig) => {
    const value = details[field.key];
    if (field.dateStyle === "datetime") {
      return formatDate(value, { includeTime: true });
    }
    if (field.dateStyle === "date") {
      return formatDate(value);
    }
    return field.format ? field.format(value) : value;
  };

  // Check if entity has been deleted
  if (isEntityDeleted(details)) {
    return (
      <Stack spacing={8} sx={containerStyles}>
        <Typography
          color={vwPalette.text.secondary}
          sx={{
            fontWeight: 600,
            fontSize: 14,
            mb: 2,
          }}
        >
          {config.title}
        </Typography>
        <Typography
          color={vwPalette.status.error.text}
          sx={[
            {
              fontSize: 13,
              fontStyle: "italic",
            },
            ...(Array.isArray(deletedMessageStyles)
              ? deletedMessageStyles
              : [deletedMessageStyles]),
          ]}
        >
          {config.deletedMessage}
        </Typography>
      </Stack>
    );
  }

  // Render fields that have values
  const fieldsWithValues = config.fields.filter((field) => details[field.key]);

  return (
    <Stack spacing={8} sx={containerStyles}>
      <Typography
        color={vwPalette.text.secondary}
        sx={{
          fontWeight: 600,
          fontSize: 14,
          mb: 2,
        }}
      >
        {config.title}
      </Typography>
      {fieldsWithValues.length > 0 ? (
        fieldsWithValues.map((field) => (
          <DetailField
            key={field.key}
            icon={field.icon}
            label={field.label}
            value={renderFieldValue(field)}
            withWrap={
              field.key.toLowerCase().includes("description") ||
              field.key.toLowerCase().includes("goal")
            }
          />
        ))
      ) : (
        <Typography
          color={status.default.text}
          sx={{
            fontSize: 13,
            fontStyle: "italic",
          }}
        >
          {config.noDataMessage}
        </Typography>
      )}
    </Stack>
  );
};

export default EntityDetailsSection;
