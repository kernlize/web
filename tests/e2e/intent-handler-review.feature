Feature: Grant review for installed intent handlers

  Scenario: the entry point asks a never-opened stack member to take a request
    Given the person opened only Notes from the Basics stack
    When Notes asks Profiles to open a profile
    Then Profiles stays closed until the person approves its grants
    When the person approves the grants
    Then Profiles opens and receives that same request
    And a later intent to the granted handler does not ask again

  Scenario: the person cancels the grants review for a stack handler
    Given the person opened only Notes from the Basics stack
    When Notes asks Profiles to open a profile
    And the person cancels the grants review
    Then Profiles stays closed and receives no grants or request

  Scenario: a remembered grant cannot bypass a firewall denial on retry
    Given the person opened only Notes from the Basics stack
    And the firewall denies Profiles access to opening other applets
    When the person approves and remembers the handler grants
    Then the review explains why Profiles did not open
    When the person cancels the review and Notes asks again
    Then the request fails without opening Profiles or asking for grants again

  Scenario: the grant review can be read and answered at every shell size in the reachability walk
    Given the person opened only Notes from the Basics stack
    When Notes asks Profiles to open a profile
    Then the review does not cut off content at short laptop, narrow or phone sizes
    And the person can reach the approval button and Remember grants checkbox by scrolling
