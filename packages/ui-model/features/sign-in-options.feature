Feature: Sign-in options in the order a person most likely wants
  The remote signer leads, then the signing extension (shown disabled when the
  page has none), then any wallet that is ready, a passkey when the device has
  one, a new local identity, looking around and a read-only identity. A wallet
  or passkey that cannot be used here moves behind "Other sign-in options" with
  a link to get it or read about it.

  Scenario: a person with a signing extension sees the remote signer first
    Given a page where the extension is present, MetaMask is "ready", OneKey is "ready", OKX is "missing" and passkeys are "ready"
    When the sign-in options are planned
    Then the list is "remote:top, extension:likely, metamask:likely, onekey:likely, passkey:likely, create:likely, look:likely, readonly:quiet"
    And the other options are "okx:download"

  Scenario: a person with wallets and no extension keeps the extension second and disabled
    Given a page where the extension is absent, MetaMask is "ready", OneKey is "ready", OKX is "missing" and passkeys are "ready"
    When the sign-in options are planned
    Then the list is "remote:top, extension:quiet, metamask:likely, onekey:likely, passkey:likely, create:likely, look:likely, readonly:quiet"
    And the extension row is disabled with an info link
    And the other options are "okx:download"

  Scenario: a person without passkeys finds the passkey behind the other options
    Given a page where the extension is absent, MetaMask is "outdated", OneKey is "missing", OKX is "unsupported" and passkeys are "unsupported"
    When the sign-in options are planned
    Then the list is "remote:top, extension:quiet, create:likely, look:likely, readonly:quiet"
    And the other options are "metamask:download, onekey:download, okx:info, passkey:info"

  Scenario: a wallet that cannot sign here waits behind the other options with an explanation
    Given a page where the extension is absent, MetaMask is "unsupported", OneKey is "missing", OKX is "missing" and passkeys are "ready"
    When the sign-in options are planned
    Then the list is "remote:top, extension:quiet, passkey:likely, create:likely, look:likely, readonly:quiet"
    And the other options are "metamask:info, onekey:download, okx:download"
