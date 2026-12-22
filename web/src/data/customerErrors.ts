/** Related orders and prescriptions must be retained; explain why deletion
 *  is unavailable instead of offering an unsupported cascading delete. */
export class CustomerHasRelatedRecordsError extends Error {
  readonly orderCount: number
  readonly prescriptionCount: number
  constructor(orderCount: number, prescriptionCount: number) {
    super(
      'Cannot delete this customer because they have existing orders or prescriptions.',
    )
    this.name = 'CustomerHasRelatedRecordsError'
    this.orderCount = orderCount
    this.prescriptionCount = prescriptionCount
  }
}
