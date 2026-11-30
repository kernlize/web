Feature: Sign-in options in the order a person most likely wants
  Every way to sign in is one row in one list. What the page offers decides
  the order and which row is the top pick: a signing extension means the
  person already has an identity, a wallet means they come from wallets, and
  nothing means a newcomer, for whom a passkey is the easiest start. The
  extension always stays in the list; a wallet or passkey that cannot be used
  here moves behind "Other sign-in options" with a link to get it or read
  about it.

  Scenario: a person with a signing extension sees the extension first
    Given a page where the extension is present, MetaMask is "ready", OneKey is "ready", OKX is "missing" and passkeys are "ready"
    When the sign-in options are planned
    Then the list is "extension:top, remote:likely, metamask:likely, onekey:likely, passkey:quiet, create:quiet, readonly:quiet, look:quiet"
    And the other options are "okx:download"

  Scenario: a person with wallets and no extension sees the wallets first
    Given a page where the extension is absent, MetaMask is "ready", OneKey is "ready", OKX is "missing" and passkeys are "ready"
    When the sign-in options are planned
    Then the list is "metamask:top, onekey:likely, passkey:likely, look:likely, create:quiet, remote:quiet, readonly:quiet, extension:quiet"
    And the extension row is disabled with an info link
    And the other options are "okx:download"

  Scenario: a newcomer sees a passkey first
    Given a page where the extension is absent, MetaMask is "outdated", OneKey is "missing", OKX is "unsupported" and passkeys are "ready"
    When the sign-in options are planned
    Then the list is "passkey:top, look:likely, create:likely, remote:quiet, readonly:quiet, extension:quiet"
    And the other options are "metamask:download, onekey:download, okx:info"

  Scenario: a newcomer without passkeys starts by looking around
    Given a page where the extension is absent, MetaMask is "unsupported", OneKey is "missing", OKX is "missing" and passkeys are "unsupported"
    When the sign-in options are planned
    Then the list is "look:top, create:likely, remote:quiet, readonly:quiet, extension:quiet"
    And the other options are "metamask:info, onekey:download, okx:download, passkey:info"
