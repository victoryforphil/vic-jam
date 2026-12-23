/** Names the account a paired desktop was connected as. The Worker refuses the request if the browser is now someone else. */
export const accountHeader = "X-Vic-Jam-Account";
export const accountPattern = /^[a-f0-9]{64}$/;
