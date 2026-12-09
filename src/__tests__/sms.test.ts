import { CCAI } from '../ccai';
import { SMS } from '../sms/sms';

const mockRequest = jest.fn();

const mockCcai = {
  getClientId: () => 'client-123',
  getApiKey: () => 'api-key-456',
  getBaseUrl: () => 'https://core.cloudcontactai.com/api',
  request: mockRequest,
} as unknown as CCAI;

const validAccount = { firstName: 'John', lastName: 'Doe', phone: '+15551234567' };
const mockResponse = { id: 'resp-1', campaignId: 'camp-1', status: 'sent' };

describe('SMS Service', () => {
  let sms: SMS;

  beforeEach(() => {
    jest.clearAllMocks();
    sms = new SMS(mockCcai);
    mockRequest.mockResolvedValue(mockResponse);
  });

  describe('send()', () => {
    it('should send SMS to multiple recipients', async () => {
      const accounts = [
        validAccount,
        { firstName: 'Jane', lastName: 'Smith', phone: '+15559876543' },
      ];
      const result = await sms.send(accounts, 'Hello ${firstName}!', 'Test Campaign');

      expect(mockRequest).toHaveBeenCalledWith(
        'post',
        '/clients/client-123/campaigns/direct',
        expect.objectContaining({
          accounts,
          message: 'Hello ${firstName}!',
          title: 'Test Campaign',
        })
      );

      expect(result).toEqual(mockResponse);
    });

    it('should throw if accounts array is empty', async () => {
      await expect(sms.send([], 'Hello', 'Test')).rejects.toThrow();
    });

    it('should throw if message is missing', async () => {
      await expect(sms.send([validAccount], '', 'Test')).rejects.toThrow();
    });

    it('should throw if title is missing', async () => {
      await expect(sms.send([validAccount], 'Hello', '')).rejects.toThrow();
    });

    it('should throw if account is missing firstName', async () => {
      const bad = { firstName: '', lastName: 'Doe', phone: '+15551234567' };
      await expect(sms.send([bad], 'Hello', 'Test')).rejects.toThrow();
    });

    it('should throw if account is missing lastName', async () => {
      const bad = { firstName: 'John', lastName: '', phone: '+15551234567' };
      await expect(sms.send([bad], 'Hello', 'Test')).rejects.toThrow();
    });

    it('should throw if account is missing phone', async () => {
      const bad = { firstName: 'John', lastName: 'Doe', phone: '' };
      await expect(sms.send([bad], 'Hello', 'Test')).rejects.toThrow();
    });

    it('should call onProgress callback when provided', async () => {
      const onProgress = jest.fn();
      await sms.send([validAccount], 'Hello', 'Test', undefined, { onProgress });
      expect(onProgress).toHaveBeenCalledWith('Preparing to send SMS');
      expect(onProgress).toHaveBeenCalledWith('Sending SMS');
      expect(onProgress).toHaveBeenCalledWith('SMS sent successfully');
    });

    it('should call onProgress with error message on failure', async () => {
      const onProgress = jest.fn();
      mockRequest.mockRejectedValueOnce(new Error('Send failed'));

      await expect(
        sms.send([validAccount], 'Hello', 'Test', undefined, { onProgress })
      ).rejects.toThrow('Send failed');
      expect(onProgress).toHaveBeenCalledWith('SMS sending failed');
    });

    it('should send data field in request (API wire format for variable substitution)', async () => {
      // Base variables always available: ${firstName}, ${lastName}, ${phone}, ${email}
      // data extends these with any additional key-value pairs the client defines
      // CloudContact substitutes them in the message: "Hello ${firstName} from ${city}!"
      const account = {
        firstName: 'John',
        lastName: 'Doe',
        phone: '+15551234567',
        data: { city: 'Miami', country: 'USA', plan: 'premium' },
      };
      await sms.send([account], 'Hello ${firstName} from ${city}, ${country}!', 'Test');

      expect(mockRequest).toHaveBeenCalledWith(
        'post',
        '/clients/client-123/campaigns/direct',
        expect.objectContaining({
          accounts: [
            expect.objectContaining({
              data: { city: 'Miami', country: 'USA', plan: 'premium' },
            }),
          ],
        })
      );
    });

    it('should send customData as messageData in request (API wire format)', async () => {
      // customData is NOT used in the message — CloudContact forwards it as-is
      // in the webhook payload so the client can process it on their end.
      // The SDK maps customData → messageData before sending (Java @JsonProperty("messageData")).
      const account = {
        firstName: 'John',
        lastName: 'Doe',
        phone: '+15551234567',
        customData: '{"orderId":"ORD-123","source":"checkout"}',
      };
      await sms.send([account], 'Your order ${orderId} is ready!', 'Test');

      expect(mockRequest).toHaveBeenCalledWith(
        'post',
        '/clients/client-123/campaigns/direct',
        expect.objectContaining({
          accounts: [
            expect.objectContaining({
              messageData: '{"orderId":"ORD-123","source":"checkout"}',
            }),
          ],
        })
      );
    });
  });

  describe('SMSResponse fields', () => {
    it('should return message and responseId from API response', async () => {
      mockRequest.mockResolvedValueOnce({
        id: 'resp-1',
        campaignId: 'camp-1',
        status: 'sent',
        message: 'SMS sent successfully',
        responseId: 'resp-id-abc',
      });

      const result = await sms.send([validAccount], 'Hello', 'Test');

      expect(result.message).toBe('SMS sent successfully');
      expect(result.responseId).toBe('resp-id-abc');
    });
  });

  describe('sendSingle()', () => {
    it('should send SMS to a single recipient', async () => {
      const result = await sms.sendSingle('John', 'Doe', '+15551234567', 'Hello!', 'Test');

      expect(mockRequest).toHaveBeenCalledWith(
        'post',
        '/clients/client-123/campaigns/direct',
        expect.objectContaining({
          accounts: [{ firstName: 'John', lastName: 'Doe', phone: '+15551234567' }],
          message: 'Hello!',
          title: 'Test',
        })
      );
      expect(result).toEqual(mockResponse);
    });

    it('should throw if phone is empty', async () => {
      await expect(sms.sendSingle('John', 'Doe', '', 'Hello', 'Test')).rejects.toThrow();
    });
  });

  describe('sendToContact()', () => {
    const queued = { id: 98231, status: 'PENDING', message: 'Hi Jane', segments: 1 };

    it('should post the message to the contact send endpoint and return the sent message', async () => {
      mockRequest.mockResolvedValue(queued);

      const result = await sms.sendToContact('c7f1', 'Hi Jane');

      expect(mockRequest).toHaveBeenCalledTimes(1);
      expect(mockRequest).toHaveBeenCalledWith('post', '/v2/messages/contact/c7f1/send', {
        message: 'Hi Jane',
      });
      expect(result).toEqual(queued);
    });

    it('should send the pictureFileKey to make an MMS', async () => {
      mockRequest.mockResolvedValue(queued);

      await sms.sendToContact('c7f1', 'Look', 'clients/1/cat.png');

      expect(mockRequest).toHaveBeenCalledWith('post', '/v2/messages/contact/c7f1/send', {
        message: 'Look',
        pictureFileKey: 'clients/1/cat.png',
      });
    });

    it('should encode the contact id in the path', async () => {
      await sms.sendToContact('a b/c', 'Hi');

      expect(mockRequest).toHaveBeenCalledWith(
        'post',
        '/v2/messages/contact/a%20b%2Fc/send',
        expect.anything()
      );
    });

    it('should not call the API without a contact id or a message', async () => {
      await expect(sms.sendToContact('', 'Hi')).rejects.toThrow('Contact ID is required');
      await expect(sms.sendToContact('c7f1', '')).rejects.toThrow('Message is required');
      expect(mockRequest).not.toHaveBeenCalled();
    });

    it('should raise the error the API answers with (unknown contact, no phone, plan limit)', async () => {
      mockRequest.mockRejectedValue(new Error('API Error: 404 - {"message":"Contact not found."}'));

      await expect(sms.sendToContact('missing', 'Hi')).rejects.toThrow('API Error: 404');
    });
  });

  describe('sendWithTemplate()', () => {
    it('should send SMS with templateId and empty message', async () => {
      const result = await sms.sendWithTemplate([validAccount], 12345, 'Template Campaign');

      expect(mockRequest).toHaveBeenCalledWith(
        'post',
        '/clients/client-123/campaigns/direct',
        expect.objectContaining({
          accounts: [validAccount],
          message: '',
          title: 'Template Campaign',
          templateId: 12345,
        })
      );
      expect(result).toEqual(mockResponse);
    });

    it('should include templateId when passed to send()', async () => {
      await sms.send([validAccount], '', 'Test', undefined, undefined, 99);

      expect(mockRequest).toHaveBeenCalledWith(
        'post',
        '/clients/client-123/campaigns/direct',
        expect.objectContaining({ templateId: 99 })
      );
    });
  });

  describe('sendSingleWithTemplate()', () => {
    it('should send SMS to a single recipient with a templateId', async () => {
      const result = await sms.sendSingleWithTemplate(
        'John',
        'Doe',
        '+15551234567',
        12345,
        'Template Campaign'
      );

      expect(mockRequest).toHaveBeenCalledWith(
        'post',
        '/clients/client-123/campaigns/direct',
        expect.objectContaining({
          accounts: [{ firstName: 'John', lastName: 'Doe', phone: '+15551234567' }],
          templateId: 12345,
          title: 'Template Campaign',
        })
      );
      expect(result).toEqual(mockResponse);
    });
  });
});
