Feature: Checking a NIP-05 address
  A person's profile can name an address such as ada@example.com. It is valid
  for their key only when the domain's nostr.json lists that key under the
  name. The domain is asked without credentials and without following
  redirects, once per address and key.

  Background:
    Given a domain "example.com" that lists "ada" as ada's key and "bob" as someone else's

  Scenario Outline: an address is valid only when its domain names the person's key
    When the shell checks "<address>" for ada
    Then the address is "<status>"

    Examples:
      | address            | status  |
      | ada@example.com    | valid   |
      | Ada@Example.com    | valid   |
      | bob@example.com    | invalid |
      | carol@example.com  | invalid |
      | not an address     | invalid |
      | ada@localhost      | invalid |

  Scenario: the domain is asked once, plainly, and nothing about the person goes with it
    When the shell checks "ada@example.com" for ada twice
    Then the domain was asked once for "https://example.com/.well-known/nostr.json?name=ada"
    And the request sent no credentials, followed no redirect and named no referrer

  Scenario Outline: a domain that does not answer properly cannot vouch either way
    Given the domain <answers>
    When the shell checks "ada@example.com" for ada
    Then the address is "unreachable"

    Examples:
      | answers                    |
      | fails                      |
      | answers with an error      |
      | answers with text          |
      | answers with too much text |
      | answers with a broken body |

  Scenario Outline: a domain whose answer names nobody makes the address invalid
    Given the domain answers with <answer>
    When the shell checks "ada@example.com" for ada
    Then the address is "invalid"

    Examples:
      | answer                   |
      | JSON that is not a list  |
      | names that are not names |

  Scenario: a key that is not a key has no valid address
    When the shell checks "ada@example.com" for the key "nope"
    Then the address is "invalid"
    And the domain was never asked

  Scenario: the profile service checks with the browser's own fetch
    Given the browser's fetch is the domain
    When the profile service checks "ada@example.com" for ada
    Then the address is "valid"
