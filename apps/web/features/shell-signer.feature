Feature: The shell's signer
  How people sign in is a module the shell swaps whole (D-089): kernl's own
  signer, or sigport. The sign-in screen is the shell's either way, so a person
  sees the same list, makes the same identities and keeps the ones they had.

  Scenario: the shell signs in through kernl's own signer unless asked otherwise
    Then the page "" in a build that names "" signs in through "kernl"
    And the page "?signer=sigport" in a build that names "" signs in through "sigport"
    And the page "" in a build that names "sigport" signs in through "sigport"
    And the page "?signer=kernl" in a build that names "sigport" signs in through "kernl"
    And the page "?signer=other" in a build that names "also-other" signs in through "kernl"

  Scenario Outline: both signers list the same ways in for the same browser
    Given a browser for signing in with <what>
    Then the "kernl" and "sigport" signers list the same ways to sign in
    And the first way to sign in is "<first>"

    Examples:
      | what                                 | first     |
      | nothing                              | passkey   |
      | no passkeys                          | look      |
      | a signing extension                  | extension |
      | a signing extension and OneKey       | extension |
      | OneKey                               | onekey    |
      | OneKey and OKX Wallet                | onekey    |
      | OKX Wallet that cannot sign          | passkey   |
      | MetaMask                             | passkey   |

  Scenario Outline: an identity kept through one signer is restored by the other
    Given a local identity made with "correct horse battery" through the "<from>" signer
    When the shell restarts with the "<to>" signer
    Then the identity is remembered as a local identity that asks for its password
    And unlocking it through the "<to>" signer with "correct horse battery" lets it sign

    Examples:
      | from    | to      |
      | kernl   | sigport |
      | sigport | kernl   |

  Scenario: a passkey gives the same identity through either signer
    Given an authenticator that gives passkey secrets
    When a passkey named "alice" is made through the "kernl" signer
    Then using that passkey through the "sigport" signer gives the same identity
    And a shell restarted with the "sigport" signer unlocks it with a prompt and signs as that identity
    And a shell restarted with the "kernl" signer unlocks it with a prompt and signs as that identity

  Scenario Outline: both signers refuse the same input in the same words
    Then the "kernl" and "sigport" signers both refuse <input> as "<reason>"

    Examples:
      | input                                 | reason                       |
      | a password of 11 characters           | Use at least 12 characters.  |
      | two passwords that differ             | invalid:password-mismatch    |
      | a pairing code without its scheme     | invalid:pairing-code         |

  Scenario Outline: a pairing code names relays that carry NIP-46
    When the "<signer>" signer shows a pairing code
    Then the pairing code names the relays "wss://bucket.coracle.social,wss://relay.primal.net,wss://relay.ditto.pub"

    Examples:
      | signer  |
      | kernl   |
      | sigport |

  Scenario Outline: a wallet identity kept through one signer is restored by the other
    Given a "<type>" identity kept by the "<from>" signer
    When the shell restarts with the "<to>" signer
    Then the "<type>" identity is remembered as it was kept

    Examples:
      | type          | from    | to      |
      | onekey        | kernl   | sigport |
      | onekey        | sigport | kernl   |
      | okx           | kernl   | sigport |
      | okx           | sigport | kernl   |
      | metamask-snap | kernl   | sigport |
      | metamask-snap | sigport | kernl   |
