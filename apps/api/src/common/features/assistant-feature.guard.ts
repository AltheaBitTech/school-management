import { CanActivate, ForbiddenException, Injectable } from '@nestjs/common';
import { FEATURE_ERROR_CODES } from './feature.constants';
import { FeatureFlagsService } from './feature-flags.service';

@Injectable()
export class AssistantFeatureGuard implements CanActivate {
  constructor(private readonly featureFlagsService: FeatureFlagsService) {}

  canActivate(): boolean {
    if (this.featureFlagsService.isAssistantEnabled()) {
      return true;
    }

    throw new ForbiddenException({
      code: FEATURE_ERROR_CODES.FEATURE_DISABLED,
      message: 'The AI assistant is disabled for this deployment',
    });
  }
}
