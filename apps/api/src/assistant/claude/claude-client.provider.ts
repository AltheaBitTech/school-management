import Anthropic from '@anthropic-ai/sdk';
import { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ASSISTANT_CONFIG_KEY, AssistantConfig } from '../../config/assistant.configuration';

export const ANTHROPIC_CLIENT = Symbol('ANTHROPIC_CLIENT');

/**
 * One Anthropic client per process. With no ANTHROPIC_API_KEY the SDK falls back to its
 * own credential chain (e.g. an `ant auth login` profile on a developer machine).
 */
export const anthropicClientProvider: Provider = {
  provide: ANTHROPIC_CLIENT,
  inject: [ConfigService],
  useFactory: (configService: ConfigService): Anthropic => {
    const config = configService.get<AssistantConfig>(ASSISTANT_CONFIG_KEY);
    return new Anthropic(config?.anthropicApiKey ? { apiKey: config.anthropicApiKey } : {});
  },
};
