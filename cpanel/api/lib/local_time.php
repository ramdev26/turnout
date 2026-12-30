<?php

/** Events have no timezone of their own. Turnout sells in Sri Lanka, so people read times in Colombo. */
const TURNOUT_LOCAL_TIMEZONE = 'Asia/Colombo';

/** Formats a stored UTC date for people to read. Returns the raw text when it is not a date. */
function format_local_time(string $rawDate, string $format): string {
  $ts = strtotime($rawDate);
  if ($ts === false) return trim($rawDate);
  return (new DateTimeImmutable('@' . $ts))
    ->setTimezone(new DateTimeZone(TURNOUT_LOCAL_TIMEZONE))
    ->format($format);
}
