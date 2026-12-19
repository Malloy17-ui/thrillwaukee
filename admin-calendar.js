(() => {
  'use strict';
  const TIME_ZONE = 'America/Chicago';
  const DAY_NAMES = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  const DAY_MS = 86400000;

  // All values are local Chicago wall clock times, independent of the viewer's device timezone.
  const schedule = DAY_NAMES.map((day, index) => ({
    day,
    slots: index === 6
      ? [{start:13*60, end:16*60, title:'Film content', kind:'film'}]
      : [
        {start:9*60, end:9*60+10, title:'Post on Instagram', kind:'morning'},
        {start:(index >= 4 ? 21 : 19)*60, end:(index >= 4 ? 21 : 19)*60+10, title:'Post on Instagram', kind:'evening'},
      ],
  }));

  function chicagoClock(now) {
    const parts = new Intl.DateTimeFormat('en-US',{
      timeZone:TIME_ZONE, year:'numeric', month:'2-digit', day:'2-digit',
      hour:'2-digit', minute:'2-digit', hourCycle:'h23',
    }).formatToParts(now);
    const values = Object.fromEntries(parts.map(({type,value}) => [type,value]));
    return {
      date:Date.UTC(+values.year,+values.month-1,+values.day),
      minutes:+values.hour*60 + +values.minute,
    };
  }

  function weekFor(now) {
    const clock = chicagoClock(now);
    const dayIndex = (new Date(clock.date).getUTCDay()+6)%7;
    const monday = clock.date-dayIndex*DAY_MS;
    return {
      clock, monday, dayIndex,
      days:schedule.map((day,index) => ({...day,index,date:monday+index*DAY_MS,today:index===dayIndex})),
    };
  }

  function upcoming(now) {
    const {clock,days} = weekFor(now);
    return days.flatMap(day => day.slots.map(slot => {
      const passed = day.date < clock.date || (day.date === clock.date && slot.start < clock.minutes);
      return {...slot,day:day.day,index:day.index,date:day.date+(passed?7*DAY_MS:0)};
    })).sort((a,b) => a.date-b.date || a.start-b.start);
  }

  const formatTime = minutes => {
    const hour = Math.floor(minutes/60);
    return (hour%12||12)+':'+String(minutes%60).padStart(2,'0')+(hour>=12?' PM':' AM');
  };
  const formatDate = (date, opts) => new Date(date).toLocaleDateString('en-US', {timeZone:'UTC',...opts});
  const shortDate = date => formatDate(date,{month:'short',day:'numeric'});
  const icsDateTime = (date,minutes) => new Date(date).toISOString().slice(0,10).replaceAll('-','')+'T'+
    String(Math.floor(minutes/60)).padStart(2,'0')+String(minutes%60).padStart(2,'0')+'00';
  const icsStamp = date => date.toISOString().slice(0,19).replaceAll('-','').replaceAll(':','')+'Z';

  function createIcs(now) {
    const lines = [
      'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Thrillwaukee//Content Calendar//EN',
      'CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:Thrillwaukee Content Calendar',
      'BEGIN:VTIMEZONE','TZID:America/Chicago',
      'BEGIN:DAYLIGHT','DTSTART:20070311T020000','RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
      'TZOFFSETFROM:-0600','TZOFFSETTO:-0500','TZNAME:CDT','END:DAYLIGHT',
      'BEGIN:STANDARD','DTSTART:20071104T020000','RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
      'TZOFFSETFROM:-0500','TZOFFSETTO:-0600','TZNAME:CST','END:STANDARD','END:VTIMEZONE',
    ];
    for(const slot of upcoming(now)) {
      const title = slot.kind==='film'?'Thrillwaukee: film content':'Thrillwaukee: post on Instagram';
      lines.push('BEGIN:VEVENT','UID:thrill-content-'+slot.index+'-'+slot.kind+'@thrillwaukee-calendar',
        'DTSTAMP:'+icsStamp(now),'DTSTART;TZID='+TIME_ZONE+':'+icsDateTime(slot.date,slot.start),
        'DTEND;TZID='+TIME_ZONE+':'+icsDateTime(slot.date,slot.end),'RRULE:FREQ=WEEKLY',
        'SUMMARY:'+title,'BEGIN:VALARM','ACTION:DISPLAY','TRIGGER:-PT10M',
        'DESCRIPTION:'+title,'END:VALARM','END:VEVENT');
    }
    return lines.concat('END:VCALENDAR','').join('\r\n');
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports={schedule,chicagoClock,weekFor,upcoming,formatTime,createIcs};
    return;
  }

  const $ = id => document.getElementById(id);
  const element = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className=className;
    if (value !== undefined) node.textContent=value;
    return node;
  };

  function render(now = new Date()) {
    const {monday,days} = weekFor(now);
    $('calendar-week-label').textContent=shortDate(monday)+' – '+formatDate(monday+6*DAY_MS,{month:'short',day:'numeric',year:'numeric'});
    const next=upcoming(now)[0];
    $('calendar-next').textContent='Next: '+next.day+' · '+formatTime(next.start)+' — '+next.title;
    const cards=$('calendar-days');
    cards.replaceChildren();
    for (const day of days) {
      const filming=day.slots[0].kind==='film';
      const card=element('article','calendar-day'+(day.today?' is-today':'')+(filming?' is-filming':''));
      if(day.today) card.setAttribute('aria-current','date');
      const header=element('div','calendar-day-header');
      header.append(element('h3','',day.day),element('span','calendar-date',shortDate(day.date)));
      if(day.today) header.append(element('span','calendar-today','today'));
      const slots=element('ul','calendar-slots');
      for (const slot of day.slots) {
        const item=element('li','calendar-slot');
        item.append(element('strong','',slot.kind==='film'?formatTime(slot.start)+' – '+formatTime(slot.end):formatTime(slot.start)),
          element('span','',slot.title));
        slots.append(item);
      }
      card.append(header,slots);
      cards.append(card);
    }
  }

  function download() {
    try {
      const blob=new Blob([createIcs(new Date())],{type:'text/calendar;charset=utf-8'});
      const url=URL.createObjectURL(blob);
      const link=element('a');
      link.href=url;
      link.download='thrillwaukee-content-calendar.ics';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      $('calendar-status').textContent='Calendar file generated. Import it once into your calendar app.';
    } catch {
      $('calendar-status').textContent='Unable to export reminders. Please try again.';
    }
  }

  window.ThrillContentCalendar = {
    init() { $('calendar-download').addEventListener('click',download); },
    open() { render(); },
    reset() { $('calendar-status').textContent=''; },
  };
})();
