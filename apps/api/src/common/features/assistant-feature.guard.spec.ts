import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ASSISTANT_CONFIG_KEY } from '../../config/assistant.configuration';
import { AssistantFeatureGuard } from './assistant-feature.guard';
import { FeatureFlagsService } from './feature-flags.service';

function guardWith(enabled: boolean | undefined): AssistantFeatureGuard {
  const configService = {
    get: (key: string) => (key === ASSISTANT_CONFIG_KEY && enabled !== undefined ? { enabled } : undefined),
  } as unknown as ConfigService;
  return new AssistantFeatureGuard(new FeatureFlagsService(configService));
}

describe('AssistantFeatureGuard', () => {
  it('blocks assistant routes when the flag is off', () => {
    expect(() => guardWith(false).canActivate()).toThrow(ForbiddenException);
  });

  it('is off by default when no configuration is loaded', () => {
    expect(() => guardWith(undefined).canActivate()).toThrow(ForbiddenException);
  });

  it('allows assistant routes when enabled', () => {
    expect(guardWith(true).canActivate()).toBe(true);
  });
});
