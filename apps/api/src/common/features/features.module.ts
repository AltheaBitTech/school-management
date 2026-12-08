import { Global, Module } from '@nestjs/common';
import { AssistantFeatureGuard } from './assistant-feature.guard';
import { AttendanceFeatureGuard } from './attendance-feature.guard';
import { FeatureFlagsService } from './feature-flags.service';

@Global()
@Module({
  providers: [FeatureFlagsService, AttendanceFeatureGuard, AssistantFeatureGuard],
  exports: [FeatureFlagsService, AttendanceFeatureGuard, AssistantFeatureGuard],
})
export class FeaturesModule {}
