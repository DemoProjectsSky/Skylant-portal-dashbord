const dateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

export const formatDateTime = (value: string | Date | null) => value ? dateTimeFormatter.format(new Date(value)) : "Not logged in";
export const formatDate = (value: string | Date) => dateFormatter.format(new Date(value));