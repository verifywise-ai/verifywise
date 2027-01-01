import { useMemo } from "react";

import { Stack, Typography } from "@mui/material";

import ProgressBar from "../../ProjectCard/ProgressBar";
import { GroupStatsCardFrame, GroupStatsCardRate } from "./style";

import { GroupStatsCardProps } from "../../../types/interfaces/i.groupStatsCard";
import { palette } from "../../../themes/palette";

/**
 * Reads as "12 of 30 requirements completed". Labels arrive capitalised
 * ("Requirements"), so the first letter is lowered, unless the label starts
 * with an acronym such as "NIST functions", which is left as it is.
 */
export function progressLabel(completed: number, total: number, label: string): string {
  const lower = /^[A-Z][A-Z]/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1);
  return `${completed} of ${total} ${lower} completed`;
}

export function GroupStatsCard({ title, completed, total }: GroupStatsCardProps) {
  const stats = useMemo(() => {
    return title.map((t, index) => {
      const completedNum = Number(completed[index]);
      const totalNum = Number(total[index]);

      const validCompleted = isNaN(completedNum) || completedNum < 0 ? 0 : completedNum;
      const validTotal = isNaN(totalNum) || totalNum < 0 ? 0 : totalNum;

      const progress = `${validCompleted}/${validTotal}`;
      const percentage = validTotal === 0 ? 0 : Math.floor((validCompleted / validTotal) * 100);

      return {
        title: t,
        completed: validCompleted,
        total: validTotal,
        progress,
        percentage: isNaN(percentage) ? 0 : percentage,
      };
    });
  }, [title, completed, total]);

  return (
    <Stack sx={GroupStatsCardFrame}>
      <Stack
        sx={{
          width: "100%",
          display: "flex",
          justifyContent: "space-between",
          gap: 8,
          mt: "10px",
        }}
      >
        {stats.map((stat) => (
          <Stack key={stat.title} sx={{ gap: 1 }}>
            <ProgressBar progress={stat.progress} />
            <Typography
              sx={{
                color: palette.text.accent,
                fontSize: 13,
              }}
            >
              {progressLabel(stat.completed, stat.total, stat.title)}
            </Typography>
          </Stack>
        ))}
      </Stack>
      <Stack sx={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        {stats.map((stat) => (
          <Typography key={stat.title} sx={GroupStatsCardRate}>
            {`${stat.percentage}%`}
          </Typography>
        ))}
      </Stack>
    </Stack>
  );
}
