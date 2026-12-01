Feature: Mitigation descriptions
  The guard panel lists every protection in plain language, with the limit
  that applies in the current profile (D-003). The limits go with the guard
  and are off while it is off; the rest are the kernel's and stay on (D-086).

  Scenario: every mitigation is described once, in display order
    When the guard describes the mitigations for the "strict" profile
    Then the guard describes 12 mitigations
    And every guard mitigation is enabled
    And the guard mitigations are listed in this order:
      | id                   | provider |
      | zero-network-sandbox | both     |
      | bound-identity       | kehto    |
      | verified-artifacts   | kehto    |
      | replay-detection     | kehto    |
      | rate-limits          | both     |
      | focus-tightening     | both     |
      | hidden-deferral      | kernl    |
      | ingress-flood        | kernl    |
      | size-caps            | kernl    |
      | firewall             | both     |
      | device-denial        | kehto    |
      | destructive-consent  | kernl    |

  Scenario: the profile sets five limits; the other protections are always on
    When the guard describes the mitigations for the "balanced" profile
    Then the guard mitigations of scope "limit" are "rate-limits, focus-tightening, hidden-deferral, ingress-flood, size-caps"
    And every guard mitigation of scope "limit" states its limit
    And no guard mitigation of scope "always" states a limit

  Scenario: while the guard is off its limits are off and the rest stay on
    When the guard describes the mitigations with the guard off
    Then the guard describes 12 mitigations
    And no guard mitigation of scope "limit" is enabled or states a limit
    And every guard mitigation of scope "always" is enabled

  Scenario: the text speaks to the user, not the protocol
    When the guard describes the mitigations for the "strict" profile
    Then no guard mitigation names a protocol

  Scenario: what the shell refuses before dispatch is described as refused, never as held
    When the guard describes the mitigations for the "strict" profile
    Then the guard mitigations "focus-tightening,ingress-flood" never claim to hold, queue or pause
    And the guard mitigations "focus-tightening,ingress-flood" say they refuse and never that they only report
    And the guard mitigation "focus-tightening" says "When an applet window is not the one you are working in, the shell counts its requests against a smaller allowance. A request over it is refused before it is handled, and the shell tells you; the applet can try again once you switch to it. The budget above still applies."

  Scenario: the sealed frame cannot open frames of its own (D-014)
    When the guard describes the mitigations for the "strict" profile
    Then the guard mitigation "zero-network-sandbox" says "Every applet runs in a sealed frame with no direct network access, and cannot open a frame of its own inside it. Anything it sends or receives goes through the shell, where you can see it, revoke what you granted, or close the applet."

  Scenario: oversized requests are refused before they are handled
    When the guard describes the mitigations for the "strict" profile
    Then the guard mitigation "size-caps" is titled "Oversized requests are refused"
    And the guard mitigation "size-caps" says "The shell measures download and long-running query requests against a maximum size. One that is too large is refused before it is handled, so nothing it asked for is fetched, and the shell tells you."

  Scenario: a hidden applet's requests are held until you can see it (D-020)
    When the guard describes the mitigations for the "strict" profile
    Then the guard mitigation "hidden-deferral" says "While an applet is minimised or hidden, the shell holds its requests and handles them, in order, once you can see it again; you can still close it. One that keeps asking for downloads past its allowance is quarantined: the download that crossed the allowance is dropped, the requests it held are discarded, and the shell closes the applet and tells you."

  Scenario: quarantine drops the message that crossed the limit
    When the guard describes the mitigations for the "strict" profile
    Then the guard mitigation "ingress-flood" says "The shell counts every message an applet sends. Requests in a burst above the per-second rate are refused before they are handled, and the shell tells you; messages that keep the window controllable still get through. An applet that keeps flooding is quarantined: the message that crossed the limit is dropped, and the shell closes the applet and tells you."

  Scenario: every overwrite or erasure of the account's record is put to the user
    When the guard describes the mitigations for the "strict" profile
    Then the guard mitigation "destructive-consent" says "Before the shell signs anything for an applet that overwrites or erases part of your public record (your profile, contacts, connections, lists or any other record a new version replaces, a deletion, or a request to erase your identity), it shows you what changes compared with the current version and waits for your answer. If the current version cannot be loaded, it says so."

  Scenario: limits reflect the strict profile
    When the guard describes the mitigations for the "strict" profile
    Then the guard mitigation "rate-limits" has limit "publish 20 per 60s, delete 5 per 60s, messages 20 per 60s"
    And the guard mitigation "focus-tightening" has limit "25% of the focused budget"
    And the guard mitigation "hidden-deferral" has limit "8 downloads while hidden"
    And the guard mitigation "ingress-flood" has limit "8 messages per second, 300 per 10s"
    And the guard mitigation "size-caps" has limit "downloads 64 KiB, queries 256 KiB"
    And the guard mitigation "zero-network-sandbox" has no limit

  Scenario: limits reflect the relaxed profile
    When the guard describes the mitigations for the "relaxed" profile
    Then the guard mitigation "focus-tightening" has limit "75% of the focused budget"
    And the guard mitigation "ingress-flood" has limit "24 messages per second, 800 per 10s"
    And the guard mitigation "size-caps" has limit "downloads 192 KiB, queries 768 KiB"

  Scenario: the firewall is described by what it does to begin with
    When the guard describes the mitigations for the "strict" profile
    Then the guard mitigation "firewall" is titled "The firewall decides what an applet may ask for"
    And the guard mitigation "firewall" says "Every request passes the firewall’s rules. They start by allowing what you granted and asking about each link. Change them in the firewall panel."
