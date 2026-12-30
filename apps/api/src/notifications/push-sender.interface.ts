export const PUSH_SENDER = Symbol('PUSH_SENDER');

export interface SendPushInput {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

export interface PushSender {
  send(input: SendPushInput): Promise<void>;
}
