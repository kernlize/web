Feature: Wallet and passkey signers
  A person can sign in with a key their wallet holds (OneKey, OKX, or a
  MetaMask Snap) or with a key derived from a passkey. The wallet's key never
  leaves the wallet; the passkey's key exists only inside a signer for as long
  as the page is open. What is persisted names the wallet or the passkey, never
  a key (D-080).

  Scenario: a OneKey identity signs through the wallet's provider
    Given a page with a OneKey wallet
    When the shell connects the OneKey identity
    Then the identity's public key is the wallet's
    And the identity signs a kind 1 event the wallet signed
    And the identity offers nip04 and no nip44

  Scenario: an OKX identity signs through the wallet's provider
    Given a page with an OKX wallet
    When the shell connects the OKX identity
    Then the identity's public key is the wallet's
    And the identity signs a kind 1 event the wallet signed

  Scenario: a wallet that returns a forged signature is refused
    Given a page with a OneKey wallet that forges signatures
    When the shell connects the OneKey identity
    Then signing a kind 1 event fails with "invalid:wallet-signature"

  Scenario: a wallet that returns a malformed key is refused
    Given a page with a OneKey wallet that returns a malformed key
    When the shell tries to connect the OneKey identity
    Then the shell refused with "invalid:wallet-key"

  Scenario: a wallet identity whose wallet is gone says so
    Given a page with no wallets
    When the shell tries to connect the OneKey identity
    Then the shell refused with "unavailable:wallet-missing"

  Scenario: wallet identities are remembered without a key
    Given kernl accounts over empty storage
    And a page with a OneKey wallet
    When the shell connects the OneKey identity and adds it
    And the shell connects the OKX identity from an OKX wallet and adds it
    Then storage key "kernl:accounts:v1" holds a "onekey" identity
    And storage key "kernl:accounts:v1" holds a "okx" identity
    And no stored account carries key material
    When kernl accounts are created again over the same storage
    Then there are 2 remembered identities

  Scenario: a MetaMask Snap identity is installed, then signs through the Snap
    Given a page with MetaMask and the identity Snap "npm:@example/identity-snap"
    When the shell connects the Snap identity
    Then MetaMask was asked to install "npm:@example/identity-snap"
    And the identity's public key is the wallet's
    And the identity signs a kind 1 event the wallet signed
    And the Snap identity encrypts and decrypts with nip44 and nip04

  Scenario: a MetaMask Snap identity is remembered by its Snap id
    Given kernl accounts over empty storage
    And a page with MetaMask and the identity Snap "npm:@example/identity-snap"
    When the shell connects the Snap identity and adds it
    Then storage key "kernl:accounts:v1" lists 1 accounts of type "metamask-snap"
    And no stored account carries key material
    When kernl accounts are created again over the same storage
    Then the restored Snap identity signs through "npm:@example/identity-snap"

  Scenario: a Snap identity without MetaMask says so
    Given a page with no wallets
    When the shell tries to connect the Snap identity "npm:@example/identity-snap"
    Then the shell refused with "unavailable:wallet-missing"

  Scenario: a Snap that returns a forged signature is refused
    Given a page with MetaMask and an identity Snap that forges signatures
    When the shell connects the Snap identity
    Then signing a kind 1 event fails with "invalid:wallet-signature"

  Scenario: a new passkey gives a key that the same passkey gives again
    Given an authenticator that supports passkey secrets
    When the shell makes a new passkey identity named "alice"
    Then the identity signs a kind 1 event for its public key
    When the shell uses the existing passkey
    Then the second identity has the same public key

  Scenario: a passkey whose secret only arrives on use still works
    Given an authenticator that returns passkey secrets only on use
    When the shell makes a new passkey identity named "alice"
    Then the identity signs a kind 1 event for its public key

  Scenario: an authenticator without passkey secrets is refused
    Given an authenticator without passkey secrets
    When the shell tries to make a new passkey identity named "alice"
    Then the shell refused with "unavailable:passkey-secret"

  Scenario: a cancelled passkey prompt is refused
    Given an authenticator whose prompt is cancelled
    When the shell tries to use the existing passkey
    Then the shell refused with "denied:passkey-cancelled"

  Scenario: a remembered passkey identity is locked until its passkey is used
    Given kernl accounts over empty storage
    And an authenticator that supports passkey secrets
    When the shell makes a new passkey identity named "alice" and adds it
    Then storage key "kernl:accounts:v1" lists 1 accounts of type "passkey"
    And no stored account carries key material
    When kernl accounts are created again over the same storage
    Then the restored passkey identity needs unlocking
    And signing with the restored identity fails with "denied:passkey-locked"
    When the restored passkey identity is unlocked
    Then the restored passkey identity no longer needs unlocking
    And the restored identity signs a kind 1 event for its public key

  Scenario: a different passkey cannot unlock a remembered identity
    Given kernl accounts over empty storage
    And an authenticator that supports passkey secrets
    When the shell makes a new passkey identity named "alice" and adds it
    And kernl accounts are created again over the same storage
    And the authenticator's secret changes
    And the restored passkey identity is unlocked
    Then the shell refused with "denied:passkey-mismatch"
    And the restored passkey identity needs unlocking

  Scenario: only locked identities need unlocking
    Given kernl accounts over empty storage
    When the shell adds a password account named "alice" and makes it active
    Then the active identity does not need unlocking
    When the shell adds a locked password identity and makes it active
    Then the active identity needs unlocking

  Scenario Outline: the page is read for ways to sign in
    Given a page with <page>
    When the shell looks for ways to sign in with the Snap "<snap>"
    Then the extension is <extension>
    And MetaMask is "<metamask>", OneKey is "<onekey>", OKX is "<okx>" and passkeys are "<passkey>"

    Examples:
      | page                                   | snap                         | extension | metamask    | onekey  | okx         | passkey     |
      | no wallets                             | npm:@example/identity-snap   | absent    | missing     | missing | missing     | unsupported |
      | a signing extension                    | npm:@example/identity-snap   | present   | missing     | missing | missing     | unsupported |
      | a OneKey wallet                        | npm:@example/identity-snap   | absent    | missing     | ready   | missing     | unsupported |
      | a OneKey wallet and a signing extension| npm:@example/identity-snap   | present   | missing     | ready   | missing     | unsupported |
      | an OKX wallet without event signing    | npm:@example/identity-snap   | absent    | missing     | missing | unsupported | unsupported |
      | MetaMask with Snaps                    | npm:@example/identity-snap   | absent    | ready       | missing | missing     | unsupported |
      | MetaMask with Snaps                    |                              | absent    | unsupported | missing | missing     | unsupported |
      | MetaMask without Snaps                 | npm:@example/identity-snap   | absent    | outdated    | missing | missing     | unsupported |
      | passkey secrets                        | npm:@example/identity-snap   | absent    | missing     | missing | missing     | ready       |
      | passkeys of unknown ability            | npm:@example/identity-snap   | absent    | missing     | missing | missing     | ready       |
      | passkeys without secrets               | npm:@example/identity-snap   | absent    | missing     | missing | missing     | unsupported |
