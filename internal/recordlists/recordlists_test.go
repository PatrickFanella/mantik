package recordlists

import (
	"strings"
	"testing"
)

func TestAllListsEveryCatalogueOnce(t *testing.T) {
	lists := All()
	if len(lists) == 0 {
		t.Fatal("no catalogues")
	}
	titles, paths := map[string]bool{}, map[string]bool{}
	for _, l := range lists {
		if l.Title == "" || !strings.HasPrefix(l.Path, "/v1/") {
			t.Errorf("%+v is not a titled service path", l)
		}
		if titles[l.Title] || paths[l.Path] {
			t.Errorf("%+v is listed twice", l)
		}
		titles[l.Title], paths[l.Path] = true, true
	}
}

func TestAllReturnsACopy(t *testing.T) {
	first := All()
	first[0].Title = "changed"
	if All()[0].Title == "changed" {
		t.Error("a caller changed the shared list")
	}
}
