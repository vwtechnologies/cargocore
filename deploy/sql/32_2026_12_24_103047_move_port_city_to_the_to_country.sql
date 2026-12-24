-- CargoCore ERP migration: 2026_12_24_103047_move_port_city_to_the_to_country
-- A port's city now belongs to its second country: the first is where goods come from (From) and the second is
-- where they arrive (To). Ports saved earlier have their city in the first country, so their two countries are
-- swapped. A port already swapped has its city in the To country and is left alone.
-- Safe to run more than once in phpMyAdmin (SQL tab). Import after earlier files in this folder.

UPDATE `ports`
JOIN `cities` ON `cities`.`id` = `ports`.`city_id`
SET `ports`.`country_id` = `ports`.`other_country_id`,
    `ports`.`other_country_id` = `cities`.`country_id`
WHERE `cities`.`country_id` = `ports`.`country_id`;

INSERT INTO `migrations` (`migration`, `batch`)
SELECT '2026_12_24_103047_move_port_city_to_the_to_country', `next_batch`.`batch`
FROM (SELECT COALESCE(MAX(`batch`), 0) + 1 AS `batch` FROM `migrations`) AS `next_batch`
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `migration` = '2026_12_24_103047_move_port_city_to_the_to_country');
