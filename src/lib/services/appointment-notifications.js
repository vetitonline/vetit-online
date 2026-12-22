import {appointmentId,AppointmentLifecycleError} from './appointment-lifecycle.js';
import {parseAppointmentTimestamp} from './appointment-slots.js';

/** No payload, recipient identifier or booking metadata leaves this projection. */
export function normalizeAppointmentNotifications(value){
 if(!value||typeof value.truncated!=='boolean'||!Array.isArray(value.notifications)||value.notifications.length>200)throw new AppointmentLifecycleError('Invalid notification inbox.',503);
 const seen=new Set();
 const notifications=value.notifications.map(row=>{
  const id=appointmentId(row?.id);
  if(seen.has(id)||typeof row.event_type!=='string'||! /^[a-z_]{1,64}$/.test(row.event_type))throw new AppointmentLifecycleError('Invalid notification inbox.',503);
  seen.add(id);
  parseAppointmentTimestamp(row.created_at);
  if(row.read_at!==null){parseAppointmentTimestamp(row.read_at);if(Date.parse(row.read_at)<Date.parse(row.created_at))throw new AppointmentLifecycleError('Invalid notification time.',503);}
  return {id,event_type:row.event_type,created_at:row.created_at,read_at:row.read_at};
 });
 return {notifications,truncated:value.truncated||notifications.length===200};
}
export function projectAppointmentNotifications(dashboard,actorId){
 const owner=appointmentId(actorId);
 if(!Array.isArray(dashboard?.notifications)||dashboard.notifications.some(row=>row?.recipient_profile_id!==owner))throw new AppointmentLifecycleError('Invalid notification ownership.',503);
 return normalizeAppointmentNotifications(dashboard);
}
