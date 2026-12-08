import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ASSISTANT_CONFIG_KEY, AssistantConfig } from '../../config/assistant.configuration';
import { FEATURES_CONFIG_KEY, FeaturesConfig } from '../../config/features.configuration';

@Injectable()
export class FeatureFlagsService {
  constructor(private readonly configService: ConfigService) {}

  isAttendanceEnabled(): boolean {
    return this.configService.get<FeaturesConfig>(FEATURES_CONFIG_KEY)?.attendanceEnabled ?? true;
  }

  isAssistantEnabled(): boolean {
    return this.configService.get<AssistantConfig>(ASSISTANT_CONFIG_KEY)?.enabled ?? false;
  }

  toPublicSnapshot(): { attendanceEnabled: boolean; assistantEnabled: boolean } {
    return {
      attendanceEnabled: this.isAttendanceEnabled(),
      assistantEnabled: this.isAssistantEnabled(),
    };
  }
}
