/**
 * sms.ts - SMS service for the CCAI API
 * Handles sending SMS messages through the Cloud Contact AI platform.
 *
 * @license MIT
 * @copyright 2025 CloudContactAI LLC
 */

import { Account, CCAI } from '../ccai';

export type SMSCampaign = {
  accounts: Account[];
  message: string;
  title: string;
  senderPhone?: string;
  templateId?: number;
};

export type SMSResponse = {
  // Define the expected response structure from the API
  id?: string;
  status?: string;
  campaignId?: string;
  message?: string;
  responseId?: string;
  messagesSent?: number;
  timestamp?: string;
  [key: string]: unknown;
};

/**
 * The message saved by {@link SMS.sendToContact}: the SMS is queued (PENDING), not delivered yet.
 */
export type SMSContactMessage = {
  id?: number;
  status?: string;
  message?: string;
  segments?: number;
  [key: string]: unknown;
};

export type SMSOptions = {
  /**
   * Optional timeout in milliseconds
   */
  timeout?: number;

  /**
   * Optional retry count for failed requests
   */
  retries?: number;

  /**
   * Optional callback for tracking progress
   */
  onProgress?: (status: string) => void;
};

export class SMS {
  private ccai: CCAI;

  /**
   * Create a new SMS service instance
   * @param ccai - The parent CCAI instance
   */
  constructor(ccai: CCAI) {
    this.ccai = ccai;
  }

  /**
   * Send an SMS message to one or more recipients
   * @param accounts - Array of recipient objects
   * @param message - The message to send (can include ${firstName} and ${lastName} variables)
   * @param title - Campaign title
   * @param options - Optional settings for the SMS send operation
   * @returns Promise resolving to the API response
   */
  async send(
    accounts: Account[],
    message: string,
    title: string,
    senderPhone?: string,
    options?: SMSOptions,
    templateId?: number
  ): Promise<SMSResponse> {
    // Validate inputs
    if (!accounts || !Array.isArray(accounts) || accounts.length === 0) {
      throw new Error('At least one account is required');
    }

    if (!message && templateId === undefined) throw new Error('Message is required');
    if (!title) throw new Error('Campaign title is required');

    // Validate each account has the required fields
    accounts.forEach((account, index) => {
      if (!account.firstName)
        throw new Error(`First name is required for account at index ${index}`);
      if (!account.lastName) throw new Error(`Last name is required for account at index ${index}`);
      if (!account.phone) throw new Error(`Phone number is required for account at index ${index}`);
    });

    // Notify progress if callback provided
    if (options?.onProgress) {
      options.onProgress('Preparing to send SMS');
    }

    const endpoint = `/clients/${this.ccai.getClientId()}/campaigns/direct`;

    // Map user-facing fields to API wire format:
    //   data       → sent as "data"        (variable substitution in message)
    //   customData → sent as "messageData" (forwarded as-is to webhook)
    const mappedAccounts = accounts.map(({ data, customData, ...rest }) => ({
      ...rest,
      ...(data !== undefined ? { data } : {}),
      ...(customData !== undefined ? { messageData: customData } : {}),
    }));

    const campaignData: SMSCampaign = {
      accounts: mappedAccounts as Account[],
      message,
      title,
    };

    if (senderPhone) {
      campaignData.senderPhone = senderPhone;
    }

    if (templateId !== undefined) {
      campaignData.templateId = templateId;
    }

    try {
      // Notify progress if callback provided
      if (options?.onProgress) {
        options.onProgress('Sending SMS');
      }

      // Make the API request
      const response = await this.ccai.request<SMSResponse>('post', endpoint, campaignData);

      // Notify progress if callback provided
      if (options?.onProgress) {
        options.onProgress('SMS sent successfully');
      }

      return response;
    } catch (error) {
      // Notify progress if callback provided
      if (options?.onProgress) {
        options.onProgress('SMS sending failed');
      }

      throw error;
    }
  }

  /**
   * Send a single SMS message to one recipient
   * @param firstName - Recipient's first name
   * @param lastName - Recipient's last name
   * @param phone - Recipient's phone number (E.164 format)
   * @param message - The message to send (can include ${firstName} and ${lastName} variables)
   * @param title - Campaign title
   * @param customData - Optional arbitrary string forwarded to your webhook handler (sent as messageData)
   * @param senderPhone - Optional sender phone number
   * @param options - Optional settings for the SMS send operation
   * @returns Promise resolving to the API response
   */
  async sendSingle(
    firstName: string,
    lastName: string,
    phone: string,
    message: string,
    title: string,
    customData?: string,
    senderPhone?: string,
    options?: SMSOptions
  ): Promise<SMSResponse> {
    const account: Account = {
      firstName,
      lastName,
      phone,
      ...(customData !== undefined ? { customData } : {}),
    };

    return this.send([account], message, title, senderPhone, options);
  }

  /**
   * Send one SMS (or MMS, with a pictureFileKey) to one existing contact, without creating a campaign.
   * The message goes out from the number the contact already texts with, so the conversation continues there.
   * The contact's id is the one the contact endpoints return; a contact's userClientId also works.
   * @param contactId - The id of an existing contact
   * @param message - The message to send (can include ${firstName} and ${lastName} variables)
   * @param pictureFileKey - Optional file key of an uploaded image, to send an MMS (see MMS.getSignedUploadUrl)
   * @returns Promise resolving to the message that was sent, queued as PENDING
   * @throws Error with the API's status and body when the request is refused: 404 (unknown contact),
   * 400 (no phone number, do-not-text, untrusted account) or 426 (plan limit)
   */
  async sendToContact(
    contactId: string,
    message: string,
    pictureFileKey?: string
  ): Promise<SMSContactMessage> {
    if (!contactId) throw new Error('Contact ID is required');
    if (!message) throw new Error('Message is required');

    const body: { message: string; pictureFileKey?: string } = { message };
    if (pictureFileKey) {
      body.pictureFileKey = pictureFileKey;
    }

    return this.ccai.request<SMSContactMessage>(
      'post',
      `/v2/messages/contact/${encodeURIComponent(contactId)}/send`,
      body
    );
  }

  /**
   * Send an SMS using a pre-approved template (for template-controlled accounts)
   * @param accounts - Array of recipient objects
   * @param templateId - ID of the approved template to use
   * @param title - Campaign title
   * @param senderPhone - Optional sender phone number
   * @param options - Optional settings
   */
  async sendWithTemplate(
    accounts: Account[],
    templateId: number,
    title: string,
    senderPhone?: string,
    options?: SMSOptions
  ): Promise<SMSResponse> {
    return this.send(accounts, '', title, senderPhone, options, templateId);
  }

  /**
   * Send an SMS to a single recipient using a pre-approved template
   */
  async sendSingleWithTemplate(
    firstName: string,
    lastName: string,
    phone: string,
    templateId: number,
    title: string,
    senderPhone?: string,
    options?: SMSOptions
  ): Promise<SMSResponse> {
    const account: Account = { firstName, lastName, phone };
    return this.sendWithTemplate([account], templateId, title, senderPhone, options);
  }
}
