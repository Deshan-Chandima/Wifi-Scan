import type { PrismaClient } from '@prisma/client';
import type { Server as SocketIOServer } from 'socket.io';
import type { AlertThresholds, EventSeverity, NetworkEventType } from '@netscope/shared';
import { toAlertDTO, toNetworkEventDTO } from '../database/serializers';
import { ensureDefaultMonitoringConfig } from '../database/client';

export interface RecordEventInput {
  networkProfileId?: string | null;
  deviceId?: string | null;
  type: NetworkEventType;
  severity: EventSeverity;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
  forceAlert?: boolean;
}

export class EventService {
  private io: SocketIOServer | null = null;

  constructor(private readonly prisma: PrismaClient) {}

  attachSocket(io: SocketIOServer): void {
    this.io = io;
  }

  emit(channel: string, payload: unknown): void {
    this.io?.emit(channel, payload);
  }

  async record(input: RecordEventInput): Promise<void> {
    const row = await this.prisma.networkEvent.create({
      data: {
        networkProfileId: input.networkProfileId ?? null,
        deviceId: input.deviceId ?? null,
        type: input.type,
        severity: input.severity,
        title: input.title,
        message: input.message,
        metadataJson: JSON.stringify(input.metadata ?? {}),
      },
    });
    const eventDto = toNetworkEventDTO(row);
    this.emit('network:event', eventDto);

    const cfg = await ensureDefaultMonitoringConfig(this.prisma);
    const shouldAlert = input.forceAlert || this.matchesThreshold(input.type, cfg.alertThresholds);

    if (shouldAlert) {
      const alertRow = await this.prisma.alert.create({
        data: {
          networkProfileId: input.networkProfileId ?? null,
          eventId: row.id,
          ruleType: input.type,
          severity: input.severity,
          title: input.title,
          message: input.message,
        },
      });
      this.emit('network:alert', toAlertDTO(alertRow));
    }
  }

  private matchesThreshold(type: NetworkEventType, thresholds: AlertThresholds): boolean {
    switch (type) {
      case 'device_discovered':
        return thresholds.alertOnNewDevice;
      case 'unknown_device_discovered':
        return thresholds.alertOnUnknownDevice;
      case 'device_disconnected':
        return thresholds.alertOnDeviceDisconnect;
      case 'network_changed':
        return thresholds.alertOnNetworkChange;
      case 'router_connection_failed':
        return thresholds.alertOnRouterFailure;
      case 'high_bandwidth':
      case 'monitoring_stopped':
      case 'dns_connector_error':
        return true;
      default:
        return false;
    }
  }
}
