export type AppointmentNotification={id:string;event_type:string;created_at:string;read_at:string|null};
export type AppointmentNotificationInbox={notifications:AppointmentNotification[];truncated:boolean};
export function normalizeAppointmentNotifications(value:unknown):AppointmentNotificationInbox;
export function projectAppointmentNotifications(dashboard:unknown,actorId:string):AppointmentNotificationInbox;
