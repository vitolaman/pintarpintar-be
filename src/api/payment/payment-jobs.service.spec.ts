import { OrderPaymentRecheckService } from './order-payment-recheck.service';
import { OrderPaymentService } from './order-payment.service';
import { PaymentJobsService } from './payment-jobs.service';

describe('PaymentJobsService.recheckUnpaidOrders', () => {
  const recheckDue = jest.fn();
  const jobs = new PaymentJobsService(
    {} as OrderPaymentService,
    { recheckDue } as unknown as OrderPaymentRecheckService,
  );
  jest.spyOn(jobs['logger'], 'error').mockImplementation();

  it('never runs twice at once, and runs again after a failure', async () => {
    let fail: (error: Error) => void;
    recheckDue.mockReturnValueOnce(
      new Promise((_resolve, reject) => (fail = reject)),
    );
    const first = jobs.recheckUnpaidOrders();
    await jobs.recheckUnpaidOrders();
    expect(recheckDue).toHaveBeenCalledTimes(1);

    fail(new Error('database is down'));
    await first;
    await jobs.recheckUnpaidOrders();
    expect(recheckDue).toHaveBeenCalledTimes(2);
  });
});
