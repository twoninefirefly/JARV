// The few names the screens need from the Matrix library, so the preview does not carry the library itself.
export const EventStatus = { NOT_SENT: 'not_sent', SENDING: 'sending', CANCELLED: 'cancelled' } as const;
export const EventType = {
  RoomMessage: 'm.room.message',
  RoomMessageEncrypted: 'm.room.encrypted',
  Reaction: 'm.reaction',
  RoomCreate: 'm.room.create',
  RoomName: 'm.room.name',
  RoomMember: 'm.room.member',
} as const;
export const RelationType = { Annotation: 'm.annotation', Replace: 'm.replace' } as const;
export const Direction = { Backward: 'b', Forward: 'f' } as const;
export type MatrixEvent = any;
export type Room = any;
export type IMyDevice = any;
