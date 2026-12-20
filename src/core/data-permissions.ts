export const optionalDataTypes = [
  'authenticationInfo',
  'financialAndPaymentInfo',
  'locationInfo',
  'personalCommunications',
  'personallyIdentifyingInfo',
] as const;

export type DataType = typeof optionalDataTypes[number];

export const accountData = ['authenticationInfo', 'personallyIdentifyingInfo'] satisfies DataType[];
export const garminData = ['authenticationInfo', 'locationInfo'] satisfies DataType[];
