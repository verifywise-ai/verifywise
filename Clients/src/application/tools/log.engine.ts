import { store } from "../redux/store";

interface LogProps {
  type: "info" | "error" | "event";
  message: string;
  timestamp?: Date;
  users?: any[]; // Add users as an optional parameter
  details?: Record<string, unknown>; // Add details as an optional parameter
}

export function logEngine(props: LogProps) {
  const { type, message, timestamp = new Date(), users = [] } = props;

  // Read the in-memory session claims (the access JWT is an httpOnly cookie).
  const session = store.getState().auth?.session;

  // Find user in users list; session claims only carry the user id.
  const contextUser = session?.id ? users.find((u: any) => Number(u.id) === session.id) : null;
  const user = contextUser || (session ? { id: session.id } : {});

  const logMessage = `LOG TYPE [${type.toUpperCase()}] | FOR THE USER WITH THE FOLLOWING DETAILS OF [ID: ${
    user?.id ?? "N/A"
  }, EMAIL: ${user?.email ?? "N/A"}, NAME: ${user?.name ?? "N/A"}, SURNAME: ${
    user?.surname ?? "N/A"
  }] | MESSAGE: [${message}] | OCCURRED AT [${timestamp.toISOString()}]`;

  if (type === "info") {
    console.info(logMessage);
  } else if (type === "error") {
    console.error(logMessage);
  } else if (type === "event") {
    console.log(logMessage);
  }
}
