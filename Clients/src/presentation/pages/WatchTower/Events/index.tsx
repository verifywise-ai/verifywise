import { Stack, Typography, useTheme } from "@mui/material";
import EventsTable from "../../../components/Table/EventsTable";
import useUsers from "../../../../application/hooks/useUsers";
import { useEvents } from "../../../../application/hooks/useEvents";

const WatchTowerEvents = () => {
  const theme = useTheme();
  const { users } = useUsers();
  const {
    events,
    totalCount,
    page,
    rowsPerPage,
    isLoading,
    error,
    handleChangePage,
    handleChangeRowsPerPage,
  } = useEvents();

  return (
    <Stack className="watch-tower-events" spacing={theme.spacing(4)}>
      {error && (
        <Typography
          variant="body2"
          sx={{
            color: theme.palette.error.main,
            backgroundColor: theme.palette.error.light,
            padding: theme.spacing(2),
            borderRadius: theme.shape.borderRadius,
          }}
        >
          Failed to load events. Please try again later.
        </Typography>
      )}

      <EventsTable
        data={events}
        users={users}
        isLoading={isLoading}
        paginated={true}
        serverPagination={{
          totalCount,
          page,
          rowsPerPage,
          onPageChange: (nextPage) => handleChangePage(null, nextPage),
          onRowsPerPageChange: handleChangeRowsPerPage,
        }}
      />
    </Stack>
  );
};

export default WatchTowerEvents;
