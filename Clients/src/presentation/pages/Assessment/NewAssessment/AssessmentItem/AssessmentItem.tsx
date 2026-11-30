/**
 * This file is currently in use
 */

import { List, ListItem, ListItemButton, ListItemText, Typography, useTheme } from "@mui/material";
import { Topic } from "../../../../../application/hooks/useAssessmentAnswers";
import { background, radiusPx } from "../../../../themes/palette";
import { chartTheme } from "../../../../themes/chartTheme";

interface AssessmentItemProps {
  assessmentsValues: Topic[];
  activeTab: number;
  handleListItemClick: (event: React.MouseEvent<HTMLDivElement, MouseEvent>, index: number) => void;
}

const AssessmentItem = ({
  assessmentsValues,
  activeTab,
  handleListItemClick,
}: AssessmentItemProps) => {
  const theme = useTheme();

  return (
    <List>
      {assessmentsValues.map((topic, index) => (
        <ListItem
          key={index}
          disablePadding
          sx={{
            "display": "block",
            "& .MuiListItemButton-root.Mui-selected": {
              backgroundColor: chartTheme.action.fill,
            },
            "& .MuiListItemButton-root.Mui-selected:hover": {
              backgroundColor: chartTheme.action.fill,
            },
          }}
        >
          <ListItemButton
            selected={index === activeTab}
            onClick={(event) => handleListItemClick(event, index)}
            disableRipple
            sx={{
              paddingLeft: 4,
              borderRadius: radiusPx.sm,
              backgroundColor: index === activeTab ? chartTheme.action.fill : "transparent",
              width: 260,
              height: 40,
            }}
          >
            <ListItemText
              primary={
                <Typography
                  sx={{
                    color: index === activeTab ? `${background.main}` : theme.palette.text.primary,
                    fontSize: 13,
                  }}
                >
                  {topic.title}
                </Typography>
              }
            />
          </ListItemButton>
        </ListItem>
      ))}
    </List>
  );
};

export default AssessmentItem;
