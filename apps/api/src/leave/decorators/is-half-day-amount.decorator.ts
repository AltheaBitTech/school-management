import { ValidateBy } from 'class-validator';
import { isHalfDayIncrement } from '../utils/leave.util';

export const HALF_DAY_AMOUNT_MESSAGE = 'Enter a whole or half day amount, for example 12 or 12.5.';

export function IsHalfDayAmount(): PropertyDecorator {
  return ValidateBy({
    name: 'isHalfDayAmount',
    validator: {
      validate: (value: unknown) => typeof value === 'number' && isHalfDayIncrement(value),
      defaultMessage: () => HALF_DAY_AMOUNT_MESSAGE,
    },
  });
}
