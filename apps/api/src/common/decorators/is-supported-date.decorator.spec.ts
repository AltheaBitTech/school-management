import { validateSync } from 'class-validator';
import { IsSupportedDate } from './is-supported-date.decorator';

class Sample {
  @IsSupportedDate()
  date!: string;
}

const errorsFor = (date: string) => validateSync(Object.assign(new Sample(), { date }));

describe('IsSupportedDate', () => {
  it.each(['2026-12-30', '2027-01-05T03:30:00.000Z'])('accepts %s', (date) => {
    expect(errorsFor(date)).toHaveLength(0);
  });

  it.each(['202526-12-31', '+202777-12-09T03:30:00.000Z', '2026-02-30', '0002-01-01', '2100-01-01'])(
    'rejects %s',
    (date) => {
      expect(errorsFor(date)).toHaveLength(1);
    },
  );
});
