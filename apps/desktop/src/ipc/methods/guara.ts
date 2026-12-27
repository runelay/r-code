import {
  DesktopGuaraVmActionInputSchema,
  DesktopGuaraVmCreateInputSchema,
  DesktopGuaraVmSchema,
  DesktopProviderLoginCopyInputSchema,
  DesktopSshEnvironmentTargetSchema,
} from "@t3tools/contracts/ipc";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as GuaraClient from "../../guara/GuaraClient.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";

export const hasGuaraApiKey = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.HAS_GUARA_API_KEY_CHANNEL,
  payload: Schema.Void,
  result: Schema.Boolean,
  handler: Effect.fn("desktop.ipc.guara.hasApiKey")(function* () {
    return yield* GuaraClient.hasApiKey;
  }),
});

export const setGuaraApiKey = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SET_GUARA_API_KEY_CHANNEL,
  payload: Schema.NullOr(Schema.String),
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.guara.setApiKey")(function* (apiKey) {
    yield* GuaraClient.setApiKey(apiKey);
  }),
});

export const createGuaraVm = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.CREATE_GUARA_VM_CHANNEL,
  payload: DesktopGuaraVmCreateInputSchema,
  result: DesktopGuaraVmSchema,
  handler: Effect.fn("desktop.ipc.guara.createVm")(function* (input) {
    return yield* GuaraClient.createVm(input);
  }),
});

export const getGuaraVm = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.GET_GUARA_VM_CHANNEL,
  payload: Schema.Number,
  result: Schema.NullOr(DesktopGuaraVmSchema),
  handler: Effect.fn("desktop.ipc.guara.getVm")(function* (port) {
    return yield* GuaraClient.getVm(port);
  }),
});

export const getGuaraVmById = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.GET_GUARA_VM_BY_ID_CHANNEL,
  payload: Schema.String,
  result: DesktopGuaraVmSchema,
  handler: Effect.fn("desktop.ipc.guara.getVmById")(function* (id) {
    return yield* GuaraClient.getVmById(id);
  }),
});

export const prepareGuaraVm = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.PREPARE_GUARA_VM_CHANNEL,
  payload: Schema.String,
  result: DesktopSshEnvironmentTargetSchema,
  handler: Effect.fn("desktop.ipc.guara.prepareVm")(function* (id) {
    return yield* GuaraClient.prepareVm(id);
  }),
});

export const runGuaraVmAction = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.RUN_GUARA_VM_ACTION_CHANNEL,
  payload: DesktopGuaraVmActionInputSchema,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.guara.runVmAction")(function* ({ vm, action }) {
    yield* GuaraClient.runVmAction(vm, action);
  }),
});

export const copyProviderLoginsToSshEnvironment = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.COPY_PROVIDER_LOGINS_TO_SSH_ENVIRONMENT_CHANNEL,
  payload: DesktopProviderLoginCopyInputSchema,
  result: Schema.Array(Schema.NullOr(Schema.String)),
  handler: Effect.fn("desktop.ipc.guara.copyProviderLogins")(function* (input) {
    return yield* GuaraClient.copyProviderLogins(input);
  }),
});

export const renewGuaraVmAutoStop = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.RENEW_GUARA_VM_AUTO_STOP_CHANNEL,
  payload: Schema.Number,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.guara.renewAutoStop")(function* (port) {
    yield* GuaraClient.renewAutoStop(port);
  }),
});
