import {
  FindingStatusEnum,
  MoscowCategoryEnum,
} from '@prisma/client';
import { FindingStatus, MoscowCategory } from '@signal/shared';

export function toFindingStatusEnum(status?: string): FindingStatusEnum {
  switch (status) {
    case 'Pain Point':
    case 'pain':
      return FindingStatusEnum.pain;
    case 'Workaround':
    case 'workaround':
      return FindingStatusEnum.workaround;
    case 'Positif / Delighter':
    case 'positive':
      return FindingStatusEnum.positive;
    case 'Noise / Archived':
    case 'noise':
      return FindingStatusEnum.noise;
    default:
      return FindingStatusEnum.raw;
  }
}

export function fromFindingStatusEnum(status: FindingStatusEnum): FindingStatus {
  switch (status) {
    case FindingStatusEnum.pain:
      return 'Pain Point';
    case FindingStatusEnum.workaround:
      return 'Workaround';
    case FindingStatusEnum.positive:
      return 'Positif / Delighter';
    case FindingStatusEnum.noise:
      return 'Noise / Archived';
    default:
      return 'Raw / Perlu Triage';
  }
}

export function toMoscowCategoryEnum(category?: string): MoscowCategoryEnum {
  switch (category) {
    case 'Must-Have':
    case 'must':
      return MoscowCategoryEnum.must;
    case 'Should-Have':
    case 'should':
      return MoscowCategoryEnum.should;
    case 'Could-Have':
    case 'could':
      return MoscowCategoryEnum.could;
    case "Won't-Have":
    case 'wont':
      return MoscowCategoryEnum.wont;
    default:
      return MoscowCategoryEnum.should;
  }
}

export function fromMoscowCategoryEnum(
  category: MoscowCategoryEnum
): MoscowCategory {
  switch (category) {
    case MoscowCategoryEnum.must:
      return 'Must-Have';
    case MoscowCategoryEnum.should:
      return 'Should-Have';
    case MoscowCategoryEnum.could:
      return 'Could-Have';
    case MoscowCategoryEnum.wont:
      return "Won't-Have";
  }
}
