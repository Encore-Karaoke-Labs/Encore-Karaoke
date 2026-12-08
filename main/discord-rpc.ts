import { Client } from "@xhayper/discord-rpc";
import { BrowserWindow, ipcMain, type IpcMainEvent } from "electron";
import Config from "../config-manager";
import { deepLinks } from "./deep-links";
import { logger } from "./logger";
import { DISCORD_CLIENT_ID, platformHints } from "./runtime";
import type { RPCSetPayload } from "./types";

class DiscordRpcService {
  private client = new Client({ clientId: DISCORD_CLIENT_ID });
  private reconnectAttempts = 0;
  private isReconnecting = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private currentState = "Booting up...";
  private enabled = true;
  private running = false;
  private showPlaybackInfo = true;
  private lastPayload: RPCSetPayload | null = null;

  public getCurrentState(): string {
    return this.currentState;
  }

  public initialize(): void {
    this.enabled = true;
    this.start();
  }

  public setShowPlaybackInfo(show: boolean): void {
    if (this.showPlaybackInfo === show) return;
    this.showPlaybackInfo = show;
    if (this.lastPayload) this.applyActivity(this.lastPayload);
  }

  public setEnabled(enabled: boolean): void {
    if (this.enabled === enabled && this.running === enabled) return;
    this.enabled = enabled;

    if (enabled) {
      logger.info("DISCORD", "Rich Presence enabled.");
      this.start();
    } else {
      logger.info("DISCORD", "Rich Presence disabled.");
      this.stop();
    }
  }

  private start(): void {
    this.showPlaybackInfo =
      Config.getItem("discordRpcShowPlaybackInfo") !== false;
    this.client = new Client({ clientId: DISCORD_CLIENT_ID });
    this.running = true;
    this.setup();
    this.client
      .login()
      .catch(() => logger.error("DISCORD", "Initial login failed"));
  }

  private stop(): void {
    this.running = false;
    if (this.reconnectTimer) {
      clearInterval(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.isReconnecting = false;
    this.reconnectAttempts = 0;
    void this.client.destroy().catch(() => undefined);
  }

  public registerIpc(): void {
    ipcMain.on(
      "discord-rpc-set-enabled",
      (_event: IpcMainEvent, enabled: unknown) => {
        const next = enabled !== false && !platformHints.has("no-discord");
        Config.setItem("discordRpcEnabled", next);
        this.setEnabled(next);
      },
    );

    ipcMain.on(
      "discord-rpc-set-show-playback-info",
      (_event: IpcMainEvent, show: unknown) => {
        const next = show !== false;
        Config.setItem("discordRpcShowPlaybackInfo", next);
        this.setShowPlaybackInfo(next);
      },
    );

    ipcMain.on("setRPC", (event: IpcMainEvent, arg: RPCSetPayload) => {
      this.currentState = arg.state;
      this.lastPayload = arg;

      const win = BrowserWindow.fromWebContents(event.sender);
      if (win) win.webContents.send("update-now-playing", arg);

      this.applyActivity(arg);
    });
  }

  private applyActivity(arg: RPCSetPayload): void {
    if (!this.enabled) return;

    const activityPayload: Record<string, unknown> = {
      largeImageKey: "hoshi",
      largeImageText: "Encore Karaoke",
    };

    if (this.showPlaybackInfo) {
      activityPayload.state = arg.state;
      activityPayload.details = arg.details;
    } else {
      activityPayload.details = "Encore Karaoke";
    }

    if (arg.startTimestamp) activityPayload.startTimestamp = arg.startTimestamp;
    if (arg.endTimestamp) activityPayload.endTimestamp = arg.endTimestamp;

    if (arg.joinSecret) {
      activityPayload.partyId = arg.partyId;
      activityPayload.partySize = arg.partySize;
      activityPayload.partyMax = arg.partyMax;
      activityPayload.joinSecret = arg.joinSecret;
      activityPayload.instance = true;
    }

    if (arg.button1 && !arg.joinSecret) {
      activityPayload.buttons = [
        { label: arg.button1.label, url: arg.button1.url },
      ];
    }

    void this.client.user?.setActivity(activityPayload);
  }

  private setup(): void {
    this.client.on("ready", async () => {
      if (!this.enabled) return;
      logger.info("DISCORD", "Encore Karaoke RPC is ready!");
      this.reconnectAttempts = 0;

      try {
        await this.client.subscribe("ACTIVITY_JOIN");
        await this.client.subscribe("ACTIVITY_JOIN_REQUEST");
        logger.info("DISCORD", "Subscribed to ACTIVITY_JOIN events.");
      } catch (error) {
        logger.error("DISCORD", "Failed to subscribe to join events:");
        logger.error("DISCORD", error);
      }

      void this.client.user?.setActivity({
        details: this.showPlaybackInfo ? this.currentState : "Encore Karaoke",
        largeImageKey: "hoshi",
        largeImageText: "Encore Karaoke",
      });
    });

    this.client.on("ACTIVITY_JOIN", (data: unknown) => {
      const secret =
        typeof data === "string"
          ? data
          : (data as { secret?: string } | undefined)?.secret;
      logger.info("DISCORD", `Received join secret from Discord: ${secret}`);
      if (secret) {
        deepLinks.handleDeepLink(
          secret.startsWith("encore://")
            ? secret
            : `encore://session/${secret}`,
        );
      }
    });

    this.client.on("ACTIVITY_JOIN_REQUEST", (user: any) => {
      logger.info(
        "DISCORD",
        `Join request received from: ${user?.username ?? "Unknown"}`,
      );
    });

    this.client.on("disconnected", () => {
      if (!this.enabled || this.isReconnecting) return;
      logger.warn("DISCORD", "Disconnected. Reconnecting in 15s...");
      this.isReconnecting = true;
      this.reconnectTimer = setInterval(() => {
        if (!this.enabled) {
          this.stop();
          return;
        }
        this.reconnectAttempts++;
        logger.info(
          "DISCORD",
          `Reconnection attempt ${this.reconnectAttempts}/3`,
        );
        void this.client.destroy();
        this.client = new Client({ clientId: DISCORD_CLIENT_ID });
        this.setup();
        this.client
          .login()
          .catch(() => logger.error("DISCORD", "Login failed"));
        if (this.reconnectAttempts >= 3) {
          logger.error("DISCORD", "Failed to reconnect after 3 attempts.");
          if (this.reconnectTimer) clearInterval(this.reconnectTimer);
          this.reconnectTimer = null;
          this.isReconnecting = false;
          this.reconnectAttempts = 0;
        }
      }, 15000);
    });
  }
}

export const discordRpc = new DiscordRpcService();
