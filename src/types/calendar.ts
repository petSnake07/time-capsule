export type CalendarEvent = {
  id: string;
  title: string;
  startAt: string;
  endAt: string;
  color: string;
  note?: string;
  location?: string;
  isSample?: boolean;
};

export type EventDateTimeFieldProps = {
  label: string;
  value: Date;
  onChange: (value: Date) => void;
  disabled?: boolean;
};
