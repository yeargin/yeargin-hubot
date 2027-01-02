// Description
//   Nashville Fire Department Incidents
//
// Commands
//   hubot fire - Show all active incidents
//   hubot fire <zip code> - Filter incidents to a zip code

const dayjs = require('dayjs');
const AsciiTable = require('ascii-table');
const { WebClient } = require('@slack/web-api');
const relativeTime = require('dayjs/plugin/relativeTime');
const timezone = require('dayjs/plugin/timezone');
const utc = require('dayjs/plugin/utc');

dayjs.extend(relativeTime);
dayjs.extend(timezone);
dayjs.extend(utc);
dayjs.tz.setDefault('America/Chicago');

const zipAreas = {
  37013: 'Antioch',
  37027: 'Brentwood',
  37072: 'Goodlettsville',
  37076: 'Hermitage',
  37080: 'Joelton',
  37115: 'Madison',
  37135: 'Nolensville',
  37138: 'Old Hickory',
  37189: 'Whites Creek',
  37201: 'Downtown',
  37203: 'Gulch / Midtown',
  37204: 'Melrose / Berry Hill',
  37205: 'Belle Meade',
  37206: 'East Nashville',
  37207: 'Dickerson Pike',
  37208: 'North Nashville / Germantown',
  37209: 'West Nashville / The Nations',
  37210: 'Wedgewood-Houston',
  37211: 'Nolensville Pike / Crieve Hall',
  37212: 'Hillsboro Village / Belmont',
  37213: 'East Bank',
  37214: 'Donelson',
  37215: 'Green Hills',
  37216: 'Inglewood',
  37217: 'Airport / Priest Lake',
  37218: 'Bordeaux',
  37219: 'Downtown',
  37220: 'Oak Hill',
  37221: 'Bellevue',
  37228: 'MetroCenter',
  37232: 'Vanderbilt Medical Center',
  37240: 'Vanderbilt',
};

module.exports = (robot) => {
  // Configure dayjs
  const baseUrl = 'https://services2.arcgis.com/HdTo6HJqh92wn4D8/arcgis/rest/services/Nashville_Fire_Department_Active_Incidents_view/FeatureServer/0/query';

  const tableTitle = '🔥 Nashville Fire Active Incidents 🚒';
  const tableHeading = ['Time', 'Postal Code', 'Area', 'Type', 'Units Dispatched'];

  const buildRows = (data) => {
    const events = {};

    data.features.forEach((row) => {
      const { attributes } = row;
      const eventId = attributes.event_number;

      if (!events[eventId]) {
        events[eventId] = {
          DispatchDateTime: attributes.DispatchDateTime,
          PostalCode: attributes.PostalCode,
          incident_type_id: attributes.incident_type_id,
          units: new Set(),
        };
      }

      if (attributes.Unit_ID) {
        events[eventId].units.add(attributes.Unit_ID);
      }
    });

    const sortedEvents = Object.values(events).sort(
      (a, b) => b.DispatchDateTime - a.DispatchDateTime,
    );

    return sortedEvents.map((event) => {
      const units = Array.from(event.units).sort();
      const visibleUnits = units.slice(0, 5);
      const remaining = units.length - visibleUnits.length;

      return [
        dayjs
          .tz(event.DispatchDateTime, 'America/Chicago')
          .fromNow(),
        event.PostalCode,
        zipAreas[event.PostalCode] ?? '',
        event.incident_type_id,
        remaining > 0
          ? `${visibleUnits.join(', ')} + ${remaining} more`
          : visibleUnits.join(', '),
      ];
    });
  };

  const formatTable = (rows) => {
    const table = new AsciiTable(tableTitle);
    table.setHeading(...tableHeading);
    rows.forEach((row) => table.addRow(row));
    return table.toString();
  };

  const formatSlackBlocks = (rows) => ({
    blocks: [
      {
        type: 'header',
        text: { type: 'plain_text', text: tableTitle, emoji: true },
      },
      {
        type: 'table',
        rows: [tableHeading, ...rows.slice(0, 99)].map((row) => row.map((cell) => ({
          type: 'raw_text',
          text: String(cell ?? ''),
        }))),
      },
    ],
  });

  return robot.respond(/(?:nfd|🔥|fire|:fire:)\s?(\d{5})?/i, (msg) => {
    const zip = msg.match[1];
    const query = {
      where: '1=1',
      outFields: '*',
      returnGeometry: false,
      f: 'pjson',
    };

    if (zip) {
      query.where = `PostalCode='${zip}'`;
    }

    return robot.http(baseUrl)
      .query(query)
      .get()((err, res, body) => {
        if (err || res.statusCode !== 200) {
          robot.logger.error({ err, body });
          msg.send('Error fetching NFD active incidents');
        }

        const data = JSON.parse(body);
        if (data.features?.length === 0) {
          msg.send('No active incidents.');
          return;
        }

        const rows = buildRows(data);
        const output = formatTable(rows);

        const adapterName = robot.adapter?.name ?? robot.adapterName ?? '';
        if (/slack/i.test(adapterName)) {
          const web = new WebClient(process.env.HUBOT_SLACK_BOT_TOKEN);
          web.chat.postMessage({
            channel: msg.message.room,
            text: output,
            ...formatSlackBlocks(rows),
          }).catch((slackErr) => {
            robot.logger.error(slackErr);
            msg.send('Error posting NFD table to Slack.');
          });
          return;
        }

        msg.send(output);
      });
  });
};
