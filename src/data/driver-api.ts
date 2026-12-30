import { advanceDeliveryMutation, rejectDeliveryMutation, setOnlineMutation } from '@/api/driver';
import { safely } from '@/api/errors';
import { runMutation } from '@/api/mutate';

import type { Delivery, DeliveryStage } from './types';

/**
 * Driver actions: each one is a TanStack Query mutation against localMart-BE (see api/driver.ts).
 * Components never call the API directly. The server is the authority on every move (it checks that
 * you are online, that you hold only one delivery, and that nobody else got there first), so these
 * throw its message for the screen to show.
 */

/** The only moves a driver can make. Earlier stages belong to the merchant. */
export const driverTransitions: Partial<Record<DeliveryStage, DeliveryStage>> = {
  offered: 'accepted',
  available: 'accepted',
  accepted: 'picked_up',
  picked_up: 'delivered',
};

/** A driver carries one delivery at a time. */
export const isActive = (d: Delivery) => d.stage === 'accepted' || d.stage === 'picked_up';

export const advanceDelivery = (id: string) => safely(runMutation(advanceDeliveryMutation, id));

/**
 * Turns a delivery down: an offer made to you, one open to everyone, or one you accepted but haven't
 * collected. It goes to the next nearest driver and never comes back to you. Not possible once picked up.
 */
export const rejectDelivery = (id: string) => safely(runMutation(rejectDeliveryMutation, id));

export async function setOnline(online: boolean) {
  await safely(runMutation(setOnlineMutation, online));
}
